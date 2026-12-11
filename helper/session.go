//go:build windows

package main

// Delegação para a sessão do usuário logado.
//
// O instalador registra o driver como serviço (LocalSystem). Nesse contexto,
// EnumPrintersW(PRINTER_ENUM_CONNECTIONS) só enxerga as conexões do próprio
// LocalSystem: as impressoras compartilhadas que o usuário adicionou
// (`\\MAQUINA\Impressora`) ficam no perfil dele e não aparecem. E, mesmo que
// aparecessem, o LocalSystem se autentica na rede com a conta da máquina, que
// fora de domínio é recusada pelo computador que compartilha a impressora.
//
// Quando roda como LocalSystem, o helper relança a si mesmo com o token do
// usuário da sessão ativa (WTSQueryUserToken + CreateProcessAsUserW):
//   - --list: junta a lista do LocalSystem com a do usuário (sem duplicatas);
//   - --print numa conexão de rede (nome começa com `\\`): imprime como o
//     usuário, com as credenciais de rede dele.
//
// Sem usuário logado, ou se a delegação falhar antes de o processo filho
// começar, vale o comportamento antigo (tudo como LocalSystem).

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	// Flag interna passada ao processo filho para ele não tentar delegar de novo.
	noDelegateFlag = "no-delegate"

	// EnumPrintersW nível 2 consulta o servidor de cada conexão; com o
	// computador que compartilha a impressora desligado, a chamada pode
	// travar por muito tempo. Passado o prazo, a listagem segue só com o que
	// o LocalSystem enxerga.
	listChildTimeout = 15 * time.Second

	noActiveConsoleSession = 0xFFFFFFFF
	userDesktop            = `winsta0\default`
)

var errChildTimeout = errors.New("tempo esgotado esperando o helper na sessão do usuário")

func runningAsLocalSystem() bool {
	token, err := windows.OpenCurrentProcessToken()
	if err != nil {
		return false
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return false
	}
	system, err := windows.CreateWellKnownSid(windows.WinLocalSystemSid)
	if err != nil {
		return false
	}
	return user.User.Sid.Equals(system)
}

func isNetworkConnection(name string) bool {
	return strings.HasPrefix(name, `\\`)
}

// sessionUserToken devolve o token primário do usuário logado: o da sessão
// do console ou, se não houver ninguém nela (máquina usada só via RDP), o da
// primeira sessão ativa.
func sessionUserToken() (windows.Token, error) {
	if id := windows.WTSGetActiveConsoleSessionId(); id != noActiveConsoleSession {
		var token windows.Token
		if err := windows.WTSQueryUserToken(id, &token); err == nil {
			return token, nil
		}
	}

	var infos *windows.WTS_SESSION_INFO
	var count uint32
	if err := windows.WTSEnumerateSessions(0, 0, 1, &infos, &count); err != nil {
		return 0, fmt.Errorf("WTSEnumerateSessions: %w", err)
	}
	defer windows.WTSFreeMemory(uintptr(unsafe.Pointer(infos)))

	for _, session := range unsafe.Slice(infos, count) {
		if session.State != windows.WTSActive || session.SessionID == 0 {
			continue
		}
		var token windows.Token
		if err := windows.WTSQueryUserToken(session.SessionID, &token); err == nil {
			return token, nil
		}
	}
	return 0, errors.New("nenhum usuário logado")
}

// spawnAsUser executa este mesmo binário com o token do usuário, na sessão
// dele. stdin, stdout e stderr são handles deste processo (0 = nenhum); o
// filho recebe cópias herdáveis deles e nenhum outro handle. Devolve o handle
// do processo filho, que o chamador fecha.
func spawnAsUser(token windows.Token, args []string, stdin, stdout, stderr windows.Handle) (windows.Handle, error) {
	exe, err := os.Executable()
	if err != nil {
		return 0, fmt.Errorf("os.Executable: %w", err)
	}
	exePtr, err := windows.UTF16PtrFromString(exe)
	if err != nil {
		return 0, err
	}
	cmdLinePtr, err := windows.UTF16PtrFromString(windows.ComposeCommandLine(append([]string{exe}, args...)))
	if err != nil {
		return 0, err
	}
	dirPtr, err := windows.UTF16PtrFromString(filepath.Dir(exe))
	if err != nil {
		return 0, err
	}
	desktopPtr, err := windows.UTF16PtrFromString(userDesktop)
	if err != nil {
		return 0, err
	}

	var inherited []windows.Handle
	defer func() {
		for _, h := range inherited {
			windows.CloseHandle(h)
		}
	}()
	inheritable := func(h windows.Handle) (windows.Handle, error) {
		if h == 0 || h == windows.InvalidHandle {
			return 0, nil
		}
		var dup windows.Handle
		self := windows.CurrentProcess()
		if err := windows.DuplicateHandle(self, h, self, &dup, 0, true, windows.DUPLICATE_SAME_ACCESS); err != nil {
			return 0, fmt.Errorf("DuplicateHandle: %w", err)
		}
		inherited = append(inherited, dup)
		return dup, nil
	}
	childIn, err := inheritable(stdin)
	if err != nil {
		return 0, err
	}
	childOut, err := inheritable(stdout)
	if err != nil {
		return 0, err
	}
	childErr, err := inheritable(stderr)
	if err != nil {
		return 0, err
	}

	si := &windows.StartupInfoEx{}
	si.Cb = uint32(unsafe.Sizeof(si.StartupInfo))
	si.Desktop = desktopPtr
	si.Flags = windows.STARTF_USESTDHANDLES | windows.STARTF_USESHOWWINDOW
	si.ShowWindow = windows.SW_HIDE
	si.StdInput = childIn
	si.StdOutput = childOut
	si.StdErr = childErr

	flags := uint32(windows.CREATE_NO_WINDOW)
	inheritHandles := len(inherited) > 0
	if inheritHandles {
		// Restringe a herança aos handles de stdio: sem a lista, o filho
		// herdaria todo handle herdável deste processo.
		attrs, err := windows.NewProcThreadAttributeList(1)
		if err != nil {
			return 0, fmt.Errorf("NewProcThreadAttributeList: %w", err)
		}
		defer attrs.Delete()
		if err := attrs.Update(
			windows.PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
			unsafe.Pointer(&inherited[0]),
			uintptr(len(inherited))*unsafe.Sizeof(inherited[0]),
		); err != nil {
			return 0, fmt.Errorf("UpdateProcThreadAttribute: %w", err)
		}
		si.ProcThreadAttributeList = attrs.List()
		si.Cb = uint32(unsafe.Sizeof(*si))
		flags |= windows.EXTENDED_STARTUPINFO_PRESENT
	}

	var env *uint16
	if err := windows.CreateEnvironmentBlock(&env, token, false); err == nil {
		defer windows.DestroyEnvironmentBlock(env)
		flags |= windows.CREATE_UNICODE_ENVIRONMENT
	} else {
		env = nil
	}

	var pi windows.ProcessInformation
	if err := windows.CreateProcessAsUser(
		token, exePtr, cmdLinePtr, nil, nil, inheritHandles, flags, env, dirPtr, &si.StartupInfo, &pi,
	); err != nil {
		return 0, fmt.Errorf("CreateProcessAsUserW: %w", err)
	}
	windows.CloseHandle(pi.Thread)
	return pi.Process, nil
}

// waitExit espera o processo terminar e devolve o exit code. timeout <= 0
// espera indefinidamente; estourado o prazo, o processo é encerrado.
func waitExit(process windows.Handle, timeout time.Duration) (uint32, error) {
	ms := uint32(windows.INFINITE)
	if timeout > 0 {
		ms = uint32(timeout.Milliseconds())
	}
	event, err := windows.WaitForSingleObject(process, ms)
	if err != nil {
		return 0, fmt.Errorf("WaitForSingleObject: %w", err)
	}
	if event == uint32(windows.WAIT_TIMEOUT) {
		windows.TerminateProcess(process, exitTransferFailed)
		windows.WaitForSingleObject(process, 5000)
		return 0, errChildTimeout
	}
	var code uint32
	if err := windows.GetExitCodeProcess(process, &code); err != nil {
		return 0, fmt.Errorf("GetExitCodeProcess: %w", err)
	}
	return code, nil
}

// listAsSessionUser lista as impressoras vistas pelo usuário logado, rodando
// `--list` num processo filho com o token dele.
func listAsSessionUser() ([]listEntry, error) {
	token, err := sessionUserToken()
	if err != nil {
		return nil, err
	}
	defer token.Close()

	var readEnd, writeEnd windows.Handle
	if err := windows.CreatePipe(&readEnd, &writeEnd, nil, 0); err != nil {
		return nil, fmt.Errorf("CreatePipe: %w", err)
	}
	reader := os.NewFile(uintptr(readEnd), "session-helper-stdout")
	defer reader.Close()

	stderr, _ := windows.GetStdHandle(windows.STD_ERROR_HANDLE)
	process, err := spawnAsUser(token, []string{"--list", "--" + noDelegateFlag}, 0, writeEnd, stderr)
	// Fecha a ponta de escrita deste processo já: o EOF só chega quando o
	// filho, único dono restante, terminar.
	windows.CloseHandle(writeEnd)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(process)

	type readResult struct {
		data []byte
		err  error
	}
	done := make(chan readResult, 1)
	go func() {
		data, err := io.ReadAll(reader)
		done <- readResult{data, err}
	}()

	code, err := waitExit(process, listChildTimeout)
	if err != nil {
		return nil, err
	}
	result := <-done
	if code != exitOK {
		return nil, fmt.Errorf("helper na sessão do usuário saiu com código %d", code)
	}
	if result.err != nil {
		return nil, fmt.Errorf("leitura da saída do helper: %w", result.err)
	}
	var entries []listEntry
	if err := json.Unmarshal(result.data, &entries); err != nil {
		return nil, fmt.Errorf("saída inválida do helper na sessão do usuário: %w", err)
	}
	return entries, nil
}

// printAsSessionUser imprime como o usuário logado: o filho recebe o stdin,
// stdout e stderr deste processo e lê os bytes ESC/POS ele mesmo. started
// diz se o filho chegou a ser criado; se não, o stdin continua intacto e o
// chamador pode imprimir por conta própria.
func printAsSessionUser(name string) (code uint32, started bool, err error) {
	token, err := sessionUserToken()
	if err != nil {
		return 0, false, err
	}
	defer token.Close()

	stdin, _ := windows.GetStdHandle(windows.STD_INPUT_HANDLE)
	stdout, _ := windows.GetStdHandle(windows.STD_OUTPUT_HANDLE)
	stderr, _ := windows.GetStdHandle(windows.STD_ERROR_HANDLE)
	process, err := spawnAsUser(
		token,
		[]string{"--print", "--name", name, "--" + noDelegateFlag},
		stdin, stdout, stderr,
	)
	if err != nil {
		return 0, false, err
	}
	defer windows.CloseHandle(process)

	code, err = waitExit(process, 0)
	return code, true, err
}

// mergeEntries junta a lista do usuário com a do LocalSystem, sem repetir
// nomes (o Windows não diferencia maiúsculas em nomes de impressora). A
// impressora padrão que vale é a do usuário.
func mergeEntries(user, system []listEntry) []listEntry {
	seen := make(map[string]bool, len(user)+len(system))
	merged := make([]listEntry, 0, len(user)+len(system))
	for _, entry := range user {
		key := strings.ToLower(entry.Name)
		if seen[key] {
			continue
		}
		seen[key] = true
		merged = append(merged, entry)
	}
	for _, entry := range system {
		key := strings.ToLower(entry.Name)
		if seen[key] {
			continue
		}
		seen[key] = true
		entry.IsDefault = false
		merged = append(merged, entry)
	}
	return merged
}
