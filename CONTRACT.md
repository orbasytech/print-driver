# Orbasy Print Driver — Contrato HTTP

Fonte de verdade do contrato entre o driver local e **qualquer app** que queira
imprimir. Cada app implementa o seu próprio client contra este documento. A
implementação de referência é `apps/client/src/services/print-driver.ts` no
monorepo do Orbasy Notas.

## Transporte e segurança

- **Base URL:** `http://127.0.0.1:17004` (loopback fixo; o driver nunca escuta na LAN).
- **Header `Host`:** precisa ser `127.0.0.1:17004`, `localhost:17004` ou `[::1]:17004`. Qualquer outro → `403` (anti DNS-rebinding).
- **CORS:** a origem (domínio do app) precisa estar em `allowedOrigins` no `config.json` do driver. Requisições sem header `Origin` (não-browser) passam pelo CORS, mas continuam exigindo token.
- **Auth:** Bearer token obtido no pareamento. `Authorization: Bearer <token>`.
- **HTTPS → loopback:** navegadores tratam `127.0.0.1`/`localhost` como secure context, então uma página HTTPS pode chamar o driver sem bloqueio de mixed-content.

## Versionamento

`GET /health` retorna `contractVersion` (inteiro, major). **Atual: 2.**

- Breaking change → incrementa o major.
- Dentro de um major, só entram mudanças **aditivas** (campos novos opcionais; nunca remover/renomear).
- Cada app declara um `minContractVersion` e avisa o usuário se `contractVersion < minContractVersion` (driver desatualizado).

## Formato de erro

Todas as respostas de erro seguem:

```json
{ "success": false, "error": { "code": "STRING", "message": "..." } }
```

Códigos: `UNAUTHORIZED`, `INVALID_CODE`, `INVALID_PAYLOAD`, `NO_PRINTER`,
`NOT_CONFIGURED`, `NOT_FOUND`, `ACCESS_DENIED`, `BUSY`, `TRANSFER_FAILED`,
`VALIDATION_ERROR`, `FORBIDDEN`, `INTERNAL_ERROR`. Clients devem tratar códigos
desconhecidos como erro genérico preservando a `message`.

## Endpoints

### `GET /health` — sem auth
Detecção de presença + versão.
```json
{ "status": "ok", "name": "orbasy-print-driver", "version": "2.0.0", "contractVersion": 2, "paired": true }
```
`paired` = existe ≥1 app pareado no driver (presença global). Cada app decide o
próprio fluxo de re-pareamento pelo token local + fallback `401`.

### `POST /pair` — sem auth
Troca o código de 6 dígitos (exibido pelo driver) por um token de longa duração.
```
body: { "code": "123456", "label": "orbasy" }
```
- `code`: 6 dígitos. Cap de 5 tentativas erradas por código; depois o código é invalidado.
- `label`: 1–64 caracteres `[A-Za-z0-9 ._-]`. Identifica o app (UX/gestão, **nunca** usado para autorização). Re-parear com o mesmo `label` **substitui** o token anterior (evita órfãos) e **preserva** a impressora já escolhida.
```json
200 { "success": true, "token": "<hex>", "label": "orbasy" }
401 { "success": false, "error": { "code": "INVALID_CODE", "message": "..." } }
```

### `DELETE /pair` — auth
Revoga **apenas** o token do chamador. → `200 { "success": true }`.

### `GET /pairings` — auth
Lista apps conectados. **Nunca** expõe tokens.
```json
{ "success": true, "pairings": [
  { "label": "orbasy", "createdAt": "ISO", "lastUsedAt": "ISO", "printer": { "name": "Epson TM-T20", "manufacturer": "Epson" } }
] }
```

### `DELETE /pairings/:label` — auth
Revoga o app de `label` informado (administrativo; qualquer token válido pode
gerenciar os apps da própria máquina). → `200` ou `404 NOT_FOUND`.

### `GET /devices` — auth
Impressoras disponíveis no SO (Spooler no Windows, CUPS no Linux).
```json
{ "success": true, "devices": [ { "kind": "spooler", "name": "...", "manufacturer": "..." } ] }
```

### `GET /printer` — auth
Impressora padrão **do app chamador** (escopada pelo token).
```json
{ "success": true, "printer": { "kind": "spooler", "name": "...", "manufacturer": "..." } | null }
```

### `PUT /printer` — auth
Define a impressora padrão **do app chamador**.
```
body: { "kind": "spooler", "name": "...", "manufacturer": "..."? }
→ 200 { "success": true, "printer": {...} }
```

### `DELETE /printer` — auth
Limpa a impressora do app chamador. → `200` ou `404 NOT_CONFIGURED`.

### `POST /print` — auth
Envia bytes ESC/POS crus para a impressora **do app chamador**.
```
Content-Type: application/octet-stream
body: <bytes>  (máx. 2 MiB)
→ 200 { "success": true, "bytes": <n> }
→ 400 NO_PRINTER (app sem impressora) | INVALID_PAYLOAD
→ 404 NOT_FOUND | 403 ACCESS_DENIED | 409 BUSY | 500 TRANSFER_FAILED/INTERNAL_ERROR
```
O driver é agnóstico ao conteúdo: a formatação do cupom é gerada pelo app.
