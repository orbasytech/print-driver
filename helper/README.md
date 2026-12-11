# orbasy-print-helper

Helper Win32 chamado pelo `print-driver` para falar com o Windows Print Spooler.
Implementa duas operações via `winspool.drv`:

- `--list`: enumera impressoras instaladas (`EnumPrintersW` + `GetDefaultPrinterW`) e
  emite JSON em stdout — `[{"name": "...", "manufacturer": "...", "isDefault": false}]`.
- `--print --name "<impressora>"`: lê bytes ESC/POS de stdin e envia via
  `OpenPrinterW` + `StartDocPrinterW(RAW)` + `WritePrinter`.

## Impressoras compartilhadas (sessão do usuário)

Instalado pelo setup, o driver roda como serviço **LocalSystem**. Nesse
contexto o Windows não mostra as conexões de rede que o usuário adicionou
(`\\MAQUINA\Impressora`): elas ficam no perfil dele. E o LocalSystem se
autentica na rede com a conta da máquina, que fora de domínio é recusada pelo
computador que compartilha a impressora.

Por isso, quando roda como LocalSystem, o helper relança a si mesmo com o
token do usuário logado (`WTSQueryUserToken` + `CreateProcessAsUserW`, desktop
`winsta0\default`, sem janela):

- `--list` junta a lista do LocalSystem com a do usuário, sem nomes repetidos.
  Se a listagem do usuário passar de 15 s, segue só com a do LocalSystem.
- `--print` numa conexão de rede (nome começa com `\\`) imprime como o
  usuário, com as credenciais de rede dele. Impressoras locais continuam
  saindo pelo próprio serviço.

### Computador que compartilha a impressora desligado

Nesse caso o Windows seguraria a impressão por cerca de 2 min e depois a
aceitaria na fila local, imprimindo o cupom quando o computador voltasse: para
o app, uma requisição presa e, se ele reenviasse, um cupom duplicado depois.

Por isso, antes de imprimir numa conexão de rede, o helper tenta abrir conexão
TCP com o computador nas portas do compartilhamento de impressora (445 e 135).
Se nenhuma responder em 5 s, sai com o código 4 (`TRANSFER_FAILED`) e a
mensagem "o computador X, que compartilha a impressora, não respondeu em 5 s",
sem criar nenhum trabalho no Windows. A listagem não precisa disso: com o
computador desligado ela continua rápida, porque o Windows usa o cache da
conexão.

Com o computador ligado mas o spooler dele parado, o Windows aceita o trabalho
na hora (em ~1 s) e o entrega quando o spooler volta, como faria com qualquer
outro programa.

A sessão usada é a do console; se ninguém estiver nela (máquina acessada só
por RDP), a primeira sessão ativa. Sem usuário logado, ou se o processo filho
não puder ser criado, vale o comportamento antigo (tudo como LocalSystem). A
flag interna `--no-delegate` desliga a delegação; é a que o processo filho
recebe.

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
