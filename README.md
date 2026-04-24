# Orbasy Print Driver

Companion driver local que recebe comandos ESC/POS do browser (via HTTP) e os envia para impressoras térmicas USB. Substitui o uso de WebUSB (que tem suporte limitado em Firefox/Safari/Linux).

## Arquitetura

- HTTP server em `127.0.0.1:17004` (binding apenas em loopback).
- Pareamento por código de 6 dígitos + token persistido.
- Armazena configuração (token, impressora padrão) em:
  - Linux: `~/.config/orbasy/print-driver/config.json`
  - Windows: `%APPDATA%\Orbasy\print-driver\config.json`
- Acesso USB via `libusb` (pacote `usb` com prebuilds).

## Endpoints

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | `/health` | — | Health check + status de pareamento. |
| POST | `/pair` | — | Troca `{code}` por `{token}`. |
| GET | `/devices` | Bearer | Lista USB com bulk OUT. |
| GET/PUT/DELETE | `/printer` | Bearer | CRUD da impressora padrão. |
| POST | `/print` | Bearer | Envia bytes ESC/POS (`application/octet-stream`). |

## Desenvolvimento

```bash
npm run dev              # tsx watch
npm run check-types
npm run lint
npm run build            # tsc → dist/
```

## Empacotamento

Gera binários standalone usando [`@yao-pkg/pkg`](https://github.com/yao-pkg/pkg-binaries):

```bash
npm run package          # linux + windows x64
npm run package:linux    # só Linux
npm run package:windows  # só Windows
```

Artefatos vão para `bin/linux-x64/` e `bin/win-x64/`, já com:
- Binário principal (`orbasy-print-driver` ou `.exe`)
- `prebuilds/<platform>/node.napi.node` (nativo do libusb)
- Assets de plataforma (scripts de instalação, unit systemd, NSIS)

### Distribuição

**Linux:** fornecer tar.gz de `bin/linux-x64/` com `install.sh`.
```bash
./install.sh             # instala em ~/.local/share/orbasy/print-driver
                         # + systemd user unit + udev rule (sudo)
```

**Windows:** rodar `makensis orbasy-print-driver.nsi` em `bin/win-x64/` para gerar
`OrbasyPrintDriverSetup-<version>.exe` (requer NSIS instalado na máquina de build).
O instalador registra uma Task Scheduler entry "OrbasyPrintDriver" para autostart no login.

## CLI flags

```
--reset-pairing   Apaga o token salvo e gera um novo código.
--version, -v     Exibe a versão.
--help, -h        Ajuda.
```
