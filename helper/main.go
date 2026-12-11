//go:build windows

package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	exitOK             = 0
	exitNotFound       = 1
	exitAccessDenied   = 2
	exitBusy           = 3
	exitTransferFailed = 4
	exitUsage          = 5

	printerEnumLocal       = 0x00000002
	printerEnumConnections = 0x00000004
)

var (
	winspool               = windows.NewLazySystemDLL("winspool.drv")
	procEnumPrintersW      = winspool.NewProc("EnumPrintersW")
	procOpenPrinterW       = winspool.NewProc("OpenPrinterW")
	procClosePrinter       = winspool.NewProc("ClosePrinter")
	procStartDocPrinterW   = winspool.NewProc("StartDocPrinterW")
	procEndDocPrinter      = winspool.NewProc("EndDocPrinter")
	procStartPagePrinter   = winspool.NewProc("StartPagePrinter")
	procEndPagePrinter     = winspool.NewProc("EndPagePrinter")
	procWritePrinter       = winspool.NewProc("WritePrinter")
	procGetDefaultPrinterW = winspool.NewProc("GetDefaultPrinterW")
)

type printerInfo2 struct {
	PServerName         *uint16
	PPrinterName        *uint16
	PShareName          *uint16
	PPortName           *uint16
	PDriverName         *uint16
	PComment            *uint16
	PLocation           *uint16
	PDevMode            uintptr
	PSepFile            *uint16
	PPrintProcessor     *uint16
	PDatatype           *uint16
	PParameters         *uint16
	PSecurityDescriptor uintptr
	Attributes          uint32
	Priority            uint32
	DefaultPriority     uint32
	StartTime           uint32
	UntilTime           uint32
	Status              uint32
	CJobs               uint32
	AveragePPM          uint32
}

type docInfo1 struct {
	DocName    *uint16
	OutputFile *uint16
	Datatype   *uint16
}

type listEntry struct {
	Name         string `json:"name"`
	Manufacturer string `json:"manufacturer,omitempty"`
	IsDefault    bool   `json:"isDefault"`
}

const (
	errFileNotFound      = 2
	errAccessDenied      = 5
	errBusy              = 170
	errInvalidPrinter    = 1801
	errPrinterNotFound   = 1797
)

func mapErrorCode(err error) int {
	if err == nil {
		return exitOK
	}
	var errno syscall.Errno
	if errors.As(err, &errno) {
		switch uintptr(errno) {
		case errFileNotFound, errInvalidPrinter, errPrinterNotFound:
			return exitNotFound
		case errAccessDenied:
			return exitAccessDenied
		case errBusy:
			return exitBusy
		}
	}
	return exitTransferFailed
}

func fail(code int, format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(code)
}

func getDefaultPrinterName() string {
	var size uint32
	procGetDefaultPrinterW.Call(0, uintptr(unsafe.Pointer(&size)))
	if size == 0 {
		return ""
	}
	buf := make([]uint16, size)
	r1, _, _ := procGetDefaultPrinterW.Call(
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(unsafe.Pointer(&size)),
	)
	if r1 == 0 {
		return ""
	}
	return windows.UTF16ToString(buf)
}

func listPrinters() ([]listEntry, error) {
	flags := uint32(printerEnumLocal | printerEnumConnections)
	var needed, returned uint32
	procEnumPrintersW.Call(
		uintptr(flags),
		0,
		2,
		0,
		0,
		uintptr(unsafe.Pointer(&needed)),
		uintptr(unsafe.Pointer(&returned)),
	)
	if needed == 0 {
		return []listEntry{}, nil
	}

	buf := make([]byte, needed)
	r1, _, callErr := procEnumPrintersW.Call(
		uintptr(flags),
		0,
		2,
		uintptr(unsafe.Pointer(&buf[0])),
		uintptr(needed),
		uintptr(unsafe.Pointer(&needed)),
		uintptr(unsafe.Pointer(&returned)),
	)
	if r1 == 0 {
		if errno, ok := callErr.(syscall.Errno); ok && errno != 0 {
			return nil, errno
		}
		return nil, errors.New("EnumPrintersW falhou")
	}

	defaultName := getDefaultPrinterName()

	infos := unsafe.Slice((*printerInfo2)(unsafe.Pointer(&buf[0])), int(returned))
	entries := make([]listEntry, 0, int(returned))
	for i := range infos {
		name := utf16PtrToString(infos[i].PPrinterName)
		if name == "" {
			continue
		}
		entries = append(entries, listEntry{
			Name:         name,
			Manufacturer: utf16PtrToString(infos[i].PDriverName),
			IsDefault:    name == defaultName,
		})
	}
	return entries, nil
}

func utf16PtrToString(ptr *uint16) string {
	if ptr == nil {
		return ""
	}
	return windows.UTF16PtrToString(ptr)
}

func runList(delegate bool) {
	entries, err := listPrinters()
	if delegate {
		userEntries, userErr := listAsSessionUser()
		switch {
		case userErr != nil:
			fmt.Fprintf(os.Stderr, "aviso: lista da sessão do usuário indisponível: %v\n", userErr)
		case err != nil:
			entries, err = userEntries, nil
		default:
			entries = mergeEntries(userEntries, entries)
		}
	}
	if err != nil {
		fail(mapErrorCode(err), "EnumPrintersW: %v", err)
	}
	out, err := json.Marshal(entries)
	if err != nil {
		fail(exitTransferFailed, "json marshal: %v", err)
	}
	os.Stdout.Write(out)
	os.Stdout.Write([]byte{'\n'})
}

func runPrint(name string, delegate, checkHost bool) {
	if name == "" {
		fail(exitUsage, "--name é obrigatório")
	}

	// Máquina que compartilha a impressora desligada: falha rápido, antes de
	// criar qualquer trabalho no Windows. Ver reachability.go. O processo
	// filho (--no-delegate) pula a checagem: o pai já fez.
	if checkHost && isNetworkConnection(name) {
		host := connectionHost(name)
		if err := checkShareHost(host, reachabilityTimeout); err != nil {
			fail(exitTransferFailed, "%s", unreachableMessage(host, reachabilityTimeout, err))
		}
	}

	// Conexões de rede (`\\MAQUINA\Impressora`) são do perfil do usuário e
	// usam as credenciais dele: imprime na sessão dele. Impressoras locais
	// continuam saindo pelo próprio serviço.
	if delegate && isNetworkConnection(name) {
		code, started, err := printAsSessionUser(name)
		if started {
			if err != nil {
				fail(exitTransferFailed, "helper na sessão do usuário: %v", err)
			}
			if code > exitUsage {
				fail(exitTransferFailed, "helper na sessão do usuário terminou com código 0x%X", code)
			}
			os.Exit(int(code))
		}
		fmt.Fprintf(os.Stderr, "aviso: impressão na sessão do usuário indisponível (%v); tentando como serviço\n", err)
	}

	bytes, err := io.ReadAll(os.Stdin)
	if err != nil {
		fail(exitTransferFailed, "leitura de stdin: %v", err)
	}
	if len(bytes) == 0 {
		fail(exitUsage, "stdin vazio")
	}

	namePtr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		fail(exitUsage, "nome inválido: %v", err)
	}

	var handle windows.Handle
	r1, _, callErr := procOpenPrinterW.Call(
		uintptr(unsafe.Pointer(namePtr)),
		uintptr(unsafe.Pointer(&handle)),
		0,
	)
	if r1 == 0 {
		fail(mapErrorCode(callErr), "OpenPrinterW: %v", callErr)
	}
	defer procClosePrinter.Call(uintptr(handle))

	docNamePtr, _ := windows.UTF16PtrFromString("Orbasy ESC/POS")
	datatypePtr, _ := windows.UTF16PtrFromString("RAW")
	doc := docInfo1{
		DocName:    docNamePtr,
		OutputFile: nil,
		Datatype:   datatypePtr,
	}
	r1, _, callErr = procStartDocPrinterW.Call(
		uintptr(handle),
		1,
		uintptr(unsafe.Pointer(&doc)),
	)
	if r1 == 0 {
		fail(mapErrorCode(callErr), "StartDocPrinterW: %v", callErr)
	}
	defer procEndDocPrinter.Call(uintptr(handle))

	r1, _, callErr = procStartPagePrinter.Call(uintptr(handle))
	if r1 == 0 {
		fail(mapErrorCode(callErr), "StartPagePrinter: %v", callErr)
	}
	defer procEndPagePrinter.Call(uintptr(handle))

	const chunkSize = 4096
	for offset := 0; offset < len(bytes); offset += chunkSize {
		end := offset + chunkSize
		if end > len(bytes) {
			end = len(bytes)
		}
		slice := bytes[offset:end]
		var written uint32
		r1, _, callErr = procWritePrinter.Call(
			uintptr(handle),
			uintptr(unsafe.Pointer(&slice[0])),
			uintptr(len(slice)),
			uintptr(unsafe.Pointer(&written)),
		)
		if r1 == 0 || int(written) != len(slice) {
			fail(mapErrorCode(callErr), "WritePrinter: escrito %d de %d (%v)", written, len(slice), callErr)
		}
	}
}

func main() {
	listMode := flag.Bool("list", false, "Lista as impressoras instaladas (JSON em stdout)")
	printMode := flag.Bool("print", false, "Imprime bytes recebidos via stdin para a impressora --name")
	name := flag.String("name", "", "Nome da impressora (modo --print)")
	noDelegate := flag.Bool(noDelegateFlag, false, "Não relança na sessão do usuário logado (uso interno)")
	flag.Parse()

	// Rodando como serviço (LocalSystem), parte do trabalho vai para a sessão
	// do usuário logado. Ver session.go.
	delegate := !*noDelegate && runningAsLocalSystem()

	switch {
	case *listMode && !*printMode:
		runList(delegate)
	case *printMode && !*listMode:
		runPrint(*name, delegate, !*noDelegate)
	default:
		fail(exitUsage, "uso: orbasy-print-helper --list | --print --name <nome>")
	}
}
