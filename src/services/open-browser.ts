import { spawn } from "node:child_process";

// Aceita apenas URLs http/https locais (o driver só chama com
// `http://127.0.0.1:PORT/`). Rejeitar outros schemes evita que um bug futuro
// transforme essa função em vetor de execução arbitrária via cmd/powershell.
function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function openInBrowser(url: string): void {
  if (!isSafeHttpUrl(url)) return;

  let command: string;
  let args: string[];

  if (process.platform === "win32") {
    // Start-Process no PowerShell é a forma canônica de abrir um link no
    // navegador default do usuário — evita o quoting frágil de `cmd /c start`
    // (que consome o primeiro argumento como título da janela).
    command = "powershell.exe";
    args = [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Start-Process '${url.replace(/'/gu, "''")}'`,
    ];
  } else if (process.platform === "darwin") {
    command = "open";
    args = [url];
  } else {
    command = "xdg-open";
    args = [url];
  }

  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    child.on("error", () => {
      // Silently ignore — user can still visit the URL manually.
    });
    child.unref();
  } catch {
    // Best-effort only; ignore failures.
  }
}
