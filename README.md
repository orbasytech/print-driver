# Orbasy Print Driver

Companion driver local que recebe comandos ESC/POS do browser (via HTTP) e os
envia para impressoras térmicas. Substitui o uso de WebUSB (que tem suporte
limitado em Firefox/Safari/Linux).

## Arquitetura

- HTTP server em `127.0.0.1:17004` (binding apenas em loopback).
- Pareamento por código de 6 dígitos + token persistido.
- O driver fala com o **sistema de impressão do host** — não acessa USB
  diretamente. Backend escolhido em runtime por `process.platform`:
  - **Windows** → Windows Print Spooler (datatype `RAW`) via helper externo
    `orbasy-print-helper.exe` (Go) que chama `OpenPrinterW` /
    `StartDocPrinterW` / `WritePrinter`. Como o serviço roda como
    LocalSystem, o helper lista e imprime impressoras compartilhadas
    (`\\MAQUINA\Impressora`) na sessão do usuário logado — ver
    `helper/README.md`.
  - **Linux** → CUPS via CLIs do próprio CUPS (`lpstat -e`, `lpoptions -p`,
    `lp -d <nome> -o raw`). Requer o pacote `cups` instalado no sistema.
- A impressora continua instalada normalmente no SO, com o driver do fabricante
  (Bematech, Elgin, Epson TM, Daruma, Tanca) ou um driver genérico (Generic /
  Text Only no Windows; Raw queue / Generic no CUPS). Funciona com qualquer
  conexão (USB, rede, paralela, serial), e continua visível para outros
  aplicativos (utilitários do fabricante, LibreOffice etc.).
- Armazena configuração (token, impressora padrão) em:
  - Linux: `~/.config/orbasy/print-driver/config.json`
  - Windows (instalado via NSIS): `C:\ProgramData\Orbasy\print-driver\config.json`
  - Windows (exe portátil): `%APPDATA%\Orbasy\print-driver\config.json`

A impressora padrão é serializada como:

```jsonc
{ "kind": "spooler", "name": "Bematech MP-4200 TH", "manufacturer": "…" }
```

`name` é o identificador da fila no Spooler (Windows) ou no CUPS (Linux).
Configurações antigas (`kind: "usb"` ou sem `kind`) são descartadas no boot da
nova versão; o usuário re-seleciona a impressora pela UI.

## Endpoints

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | `/health` | — | Health check + status de pareamento. |
| POST | `/pair` | — | Troca `{code}` por `{token}`. |
| GET | `/devices` | Bearer | Lista impressoras cadastradas no Spooler/CUPS. |
| GET/PUT/DELETE | `/printer` | Bearer | CRUD da impressora padrão. |
| POST | `/print` | Bearer | Envia bytes ESC/POS (`application/octet-stream`). |

## Desenvolvimento

```bash
npm run dev              # tsx watch
npm run check-types
npm run lint
npm run build            # tsc → dist/
```

Linux dev local exige CUPS instalado. Windows dev local exige Go ≥ 1.22 só
para gerar o helper Win32 no `npm run package:windows`.

## Empacotamento

Gera binários standalone usando [`@yao-pkg/pkg`](https://github.com/yao-pkg/pkg-binaries):

```bash
npm run package          # linux + windows x64
npm run package:linux    # só Linux
npm run package:windows  # só Windows (requer Go ≥ 1.22 na máquina de build
                         # para compilar o helper Win32)
```

Artefatos vão para `bin/linux-x64/` e `bin/win-x64/`, já com:
- Binário principal (`orbasy-print-driver` ou `.exe`)
- **Linux**: `install.sh`, `uninstall.sh`, `orbasy-print-driver.service`.
- **Windows**: `orbasy-print-helper.exe` (helper Win32), `nssm.exe`, NSI.

### Distribuição

**Linux:** fornecer tar.gz de `bin/linux-x64/` com `install.sh`.
```bash
./install.sh             # checa CUPS, instala em ~/.local/share/orbasy/print-driver
                         # + systemd user unit. Sem prebuilds, sem udev rules.
```

**Windows:** rodar `makensis orbasy-print-driver.nsi` em `bin/win-x64/` para
gerar `OrbasyPrintDriverSetup-<version>.exe` (requer NSIS instalado na máquina
de build e `nssm.exe` presente em `bin/win-x64/` — `deploy.sh` baixa
automaticamente).

O instalador Windows:
- Registra o driver como **Windows Service** `OrbasyPrintDriver` (via nssm),
  com start automático, restart em falha e logs rotacionados em
  `C:\ProgramData\Orbasy\print-driver\logs\driver.log`.
- Roda em segundo plano (sem janela de console) e sobrevive a logoff.
- Abre automaticamente `http://127.0.0.1:17004/` no fim da instalação para
  o usuário visualizar o código de pareamento.
- Migra instalações antigas que usavam `HKLM\...\Run` ou Task Scheduler
  removendo os vestígios.

O helper Go (`apps/print-driver/helper/`) é compilado pelo
`scripts/build-binary.ts` quando o target inclui Windows. Veja
[helper/README.md](helper/README.md) para detalhes.

## CLI flags

```
--reset-pairing   Apaga o token salvo e gera um novo código.
--version, -v     Exibe a versão.
--help, -h        Ajuda.
```
