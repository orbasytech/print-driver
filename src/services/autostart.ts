import { execFile } from "node:child_process";
import { basename } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const RUN_KEY_PATH = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_VALUE_NAME = "OrbasyPrintDriver";
const PACKAGED_EXE_NAME = "orbasy-print-driver.exe";

function isPackagedWindowsBinary(): boolean {
  if (process.platform !== "win32") return false;
  if (process.env.NODE_ENV === "development") return false;
  // Instalação via NSIS usa Windows Service (nssm) — não queremos também
  // registrar HKCU\...\Run. O instalador seta esta env var no serviço.
  if (process.env.ORBASY_SERVICE_MODE === "1") return false;
  return basename(process.execPath).toLowerCase() === PACKAGED_EXE_NAME;
}

async function isRegValuePresent(hive: "HKLM" | "HKCU"): Promise<boolean> {
  try {
    await execFileAsync("reg", [
      "query",
      `${hive}\\${RUN_KEY_PATH}`,
      "/v",
      RUN_VALUE_NAME,
    ]);
    return true;
  } catch {
    return false;
  }
}

async function writeHkcuRunKey(exePath: string): Promise<void> {
  await execFileAsync("reg", [
    "add",
    `HKCU\\${RUN_KEY_PATH}`,
    "/v",
    RUN_VALUE_NAME,
    "/t",
    "REG_SZ",
    "/d",
    `"${exePath}"`,
    "/f",
  ]);
}

export async function ensureAutostart(): Promise<void> {
  if (!isPackagedWindowsBinary()) return;

  if (await isRegValuePresent("HKLM")) return;
  if (await isRegValuePresent("HKCU")) return;

  await writeHkcuRunKey(process.execPath);
  console.log(
    `Autostart registrado em HKCU\\${RUN_KEY_PATH}\\${RUN_VALUE_NAME}.`,
  );
}
