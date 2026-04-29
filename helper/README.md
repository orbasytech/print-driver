# orbasy-print-helper

Helper Win32 chamado pelo `print-driver` para falar com o Windows Print Spooler.
Implementa duas operações via `winspool.drv`:

- `--list`: enumera impressoras instaladas (`EnumPrintersW` + `GetDefaultPrinterW`) e
  emite JSON em stdout — `[{"name": "...", "manufacturer": "...", "isDefault": false}]`.
- `--print --name "<impressora>"`: lê bytes ESC/POS de stdin e envia via
  `OpenPrinterW` + `StartDocPrinterW(RAW)` + `WritePrinter`.

## Exit codes

| Code | Significado            | Mapeamento driver  |
|------|------------------------|--------------------|
| 0    | sucesso                | —                  |
| 1    | impressora não existe  | `NOT_FOUND`        |
| 2    | acesso negado          | `ACCESS_DENIED`    |
| 3    | impressora ocupada     | `BUSY`             |
| 4    | falha de transferência | `TRANSFER_FAILED`  |
| 5    | uso inválido (CLI)     | `TRANSFER_FAILED`  |

## Build

Cross-compilando de Linux/macOS:

```bash
cd apps/print-driver/helper
GOOS=windows GOARCH=amd64 go build -ldflags="-s -w" -o orbasy-print-helper.exe
```

O binário é apenas Windows (build tag `windows`); não há código para outras
plataformas porque o backend Linux fala com o CUPS diretamente via CLIs
(`lpstat`, `lp`).
