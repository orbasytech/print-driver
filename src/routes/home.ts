import type { FastifyInstance } from "fastify";
import { ensurePairingCode, isPaired } from "../services/pairing.js";
import {
  loadConfig,
  type StoredPrinter,
} from "../services/config-store.js";

function formatPrinterLabel(printer: StoredPrinter): string {
  const suffix = printer.manufacturer ? ` (${printer.manufacturer})` : "";
  return `${printer.name}${suffix}`;
}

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

function renderUnpaired(code: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Orbasy Print Driver — Código de pareamento</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="card">
    <span class="badge warn"><span class="dot"></span> Aguardando pareamento</span>
    <h1>Código de pareamento</h1>
    <p>Abra o Orbasy Notas, vá em <strong>Configurações → Impressão</strong> e informe o código abaixo.</p>
    <div class="code">${escapeHtml(code)}</div>
    <div class="hint">Válido por 5 minutos. Recarregue esta página para gerar um novo.</div>
    <div class="meta">
      Esta página é servida pelo driver local rodando em <code>127.0.0.1:17004</code>. Não feche se ainda não terminou o pareamento.
    </div>
  </div>
</body>
</html>`;
}

function renderPaired(printerLabel: string | null): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Orbasy Print Driver — Ativo</title>
  <style>${CSS}</style>
</head>
<body>
  <div class="card">
    <span class="badge"><span class="dot"></span> Driver ativo</span>
    <h1>Tudo pronto para imprimir</h1>
    <p>O driver está pareado e escutando requisições do Orbasy Notas.</p>
    ${
      printerLabel
        ? `<div class="meta"><strong>Impressora padrão:</strong> ${escapeHtml(printerLabel)}</div>`
        : `<div class="meta">Nenhuma impressora padrão configurada. Selecione uma em <strong>Configurações → Impressão</strong> no Orbasy Notas.</div>`
    }
    <div class="meta">
      Para refazer o pareamento, feche o driver e rode <code>orbasy-print-driver --reset-pairing</code>.
    </div>
  </div>
</body>
</html>`;
}

export function homeRoutes(app: FastifyInstance) {
  app.get("/", async (_request, reply) => {
    const paired = await isPaired();
    if (!paired) {
      const code = ensurePairingCode();
      return reply
        .type("text/html; charset=utf-8")
        .header("Cache-Control", "no-store")
        .send(renderUnpaired(code));
    }
    const config = await loadConfig();
    const printer = config.defaultPrinter;
    const label = printer ? formatPrinterLabel(printer) : null;
    return reply
      .type("text/html; charset=utf-8")
      .header("Cache-Control", "no-store")
      .send(renderPaired(label));
  });
}
