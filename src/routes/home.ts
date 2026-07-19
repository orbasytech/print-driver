import type { FastifyInstance } from "fastify";
import { ensurePairingCode } from "../services/pairing.js";
import { listPairings, type Pairing } from "../services/config-store.js";

const CSS = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #f5f4f1;
    color: #1c1917;
    padding: 24px;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #0f0f0e; color: #f5f4f1; }
    .card { background: #1c1917; border-color: #292524; }
    .code { background: #0f0f0e; color: #f5f4f1; border-color: #44403c; }
    .app { border-color: #292524; }
  }
  .card {
    max-width: 480px;
    width: 100%;
    background: #fff;
    border: 1px solid #e7e5e4;
    border-radius: 16px;
    padding: 32px;
    box-shadow: 0 1px 3px rgba(0,0,0,0.04), 0 8px 24px rgba(0,0,0,0.04);
  }
  h1 {
    font-size: 18px;
    font-weight: 600;
    margin: 0 0 8px;
    letter-spacing: -0.01em;
  }
  h2 {
    font-size: 13px;
    font-weight: 600;
    margin: 24px 0 8px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #78716c;
  }
  p {
    margin: 0;
    color: #78716c;
    line-height: 1.5;
    font-size: 14px;
  }
  .code {
    margin: 24px 0 8px;
    padding: 20px 24px;
    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    font-size: 40px;
    font-weight: 600;
    letter-spacing: 0.4em;
    text-align: center;
    background: #fafaf9;
    border: 1px solid #e7e5e4;
    border-radius: 12px;
    color: #1c1917;
  }
  .hint {
    font-size: 12px;
    color: #a8a29e;
    text-align: center;
    margin-top: 4px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: #dcfce7;
    color: #166534;
    font-size: 12px;
    font-weight: 500;
    margin-bottom: 16px;
  }
  .badge.warn { background: #fef3c7; color: #854d0e; }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .app {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 12px 0;
    border-top: 1px solid #e7e5e4;
    font-size: 14px;
  }
  .app:last-child { border-bottom: 1px solid #e7e5e4; }
  .app .label { font-weight: 600; }
  .app .sub { font-size: 12px; color: #a8a29e; }
  .action {
    display: inline-block;
    margin-top: 16px;
    font-size: 14px;
    color: #1c1917;
    text-decoration: underline;
  }
  @media (prefers-color-scheme: dark) {
    .action { color: #f5f4f1; }
  }
  .meta {
    margin-top: 24px;
    padding-top: 20px;
    border-top: 1px solid #e7e5e4;
    font-size: 12px;
    color: #a8a29e;
  }
  @media (prefers-color-scheme: dark) {
    .meta { border-color: #292524; }
  }
`;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/gu, (c) =>
    c === "&"
      ? "&amp;"
      : c === "<"
        ? "&lt;"
        : c === ">"
          ? "&gt;"
          : c === '"'
            ? "&quot;"
            : "&#39;",
  );
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number): string => n.toString().padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderApp(pairing: Pairing): string {
  const printer = pairing.printer
    ? escapeHtml(
        pairing.printer.manufacturer
          ? `${pairing.printer.name} (${pairing.printer.manufacturer})`
          : pairing.printer.name,
      )
    : "sem impressora configurada";
  const used = pairing.lastUsedAt
    ? `último uso ${formatDateTime(pairing.lastUsedAt)}`
    : `pareado em ${formatDateTime(pairing.createdAt)}`;
  return `<div class="app">
    <span class="label">${escapeHtml(pairing.label)}</span>
    <span class="sub">🖨 ${printer}</span>
    <span class="sub">${used}</span>
  </div>`;
}

function renderCodeSection(code: string): string {
  return `<p>Abra o app, vá em <strong>Configurações → Impressão</strong> e informe o código abaixo.</p>
    <div class="code">${escapeHtml(code)}</div>
    <div class="hint">Válido por 5 minutos. Recarregue para gerar um novo.</div>`;
}

function renderPage(pairings: Pairing[], code: string | null): string {
  const hasApps = pairings.length > 0;
  const badge = hasApps
    ? `<span class="badge"><span class="dot"></span> Driver ativo</span>`
    : `<span class="badge warn"><span class="dot"></span> Aguardando pareamento</span>`;
  const title = code
    ? "Parear novo app"
    : hasApps
      ? "Tudo pronto para imprimir"
      : "Nenhum app conectado";

  const appsSection = hasApps
    ? `<h2>Apps conectados</h2>${pairings.map(renderApp).join("")}`
    : "";

  const codeSection = code
    ? renderCodeSection(code)
    : `<p>${hasApps ? "O driver está pareado e escutando requisições." : "Nenhum app pareado ainda."}</p>`;

  const action = code
    ? ""
    : `<a class="action" href="/?pair=1">+ Parear novo app</a>`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Orbasy Print Driver</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="card">
    ${badge}
    <h1>${title}</h1>
    ${codeSection}
    ${appsSection}
    ${action}
    <div class="meta">
      Servido pelo driver local em <code>127.0.0.1:17004</code>. Para revogar um app, use a tela de Impressão no próprio app; para apagar tudo, rode <code>orbasy-print-driver --reset-pairing</code>.
    </div>
  </div>
</body>
</html>`;
}

export function homeRoutes(app: FastifyInstance) {
  app.get("/", async (request, reply) => {
    const wantsPair =
      new URL(request.url, "http://localhost").searchParams.get("pair") === "1";
    const pairings = await listPairings();
    const code = wantsPair || pairings.length === 0 ? ensurePairingCode() : null;
    return reply
      .type("text/html; charset=utf-8")
      .header("Cache-Control", "no-store")
      .send(renderPage(pairings, code));
  });
}
