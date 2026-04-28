import { spawn } from "node:child_process";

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
    child.on("error", () => undefined);
    child.unref();
  } catch {
    // abrir o navegador é best-effort; falhas não devem derrubar o driver
  }
}
