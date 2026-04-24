import { spawn } from "node:child_process";

export function openInBrowser(url: string): void {
  let command: string;
  let args: string[];

  if (process.platform === "win32") {
    command = "cmd";
    args = ["/c", "start", "", url];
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
