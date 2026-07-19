import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let tmpDir: string;

function configDir(): string {
  return join(tmpDir, "orbasy", "print-driver");
}

function configFile(): string {
  return join(configDir(), "config.json");
}

async function freshStore() {
  return import("../config-store.js");
}

async function freshPairing() {
  return import("../pairing.js");
}

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "orbasy-driver-test-"));
  process.env.XDG_CONFIG_HOME = tmpDir;
  vi.resetModules();
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("migração legado → pairings v2", () => {
  it("converte authToken + defaultPrinter em um pairing 'legacy' e reescreve o arquivo", async () => {
    mkdirSync(configDir(), { recursive: true });
    writeFileSync(
      configFile(),
      JSON.stringify({
        authToken: "legacytoken",
        defaultPrinter: {
          kind: "spooler",
          name: "Epson TM-T20",
          manufacturer: "Epson",
        },
      }),
    );

    const store = await freshStore();
    const config = await store.loadConfig();

    expect(config.configVersion).toBe(2);
    expect(config.pairings).toHaveLength(1);
    expect(config.pairings[0]).toMatchObject({
      token: "legacytoken",
      label: "legacy",
      printer: { name: "Epson TM-T20", manufacturer: "Epson" },
    });

    const onDisk: unknown = JSON.parse(readFileSync(configFile(), "utf-8"));
    expect(onDisk).toMatchObject({ configVersion: 2 });
    if (typeof onDisk === "object" && onDisk !== null) {
      expect("authToken" in onDisk).toBe(false);
      expect("defaultPrinter" in onDisk).toBe(false);
    }
  });

  it("é idempotente: recarregar um config já v2 não altera o disco", async () => {
    mkdirSync(configDir(), { recursive: true });
    writeFileSync(configFile(), JSON.stringify({ authToken: "t" }));

    const store1 = await freshStore();
    await store1.loadConfig();
    const first = readFileSync(configFile(), "utf-8");

    vi.resetModules();
    const store2 = await freshStore();
    await store2.loadConfig();
    const second = readFileSync(configFile(), "utf-8");

    expect(second).toBe(first);
  });
});

describe("mutex de escrita do config", () => {
  it("dois pareamentos concorrentes não perdem token", async () => {
    const store = await freshStore();
    await store.loadConfig();

    await Promise.all([
      store.addOrReplacePairing({ token: "t1", label: "a" }),
      store.addOrReplacePairing({ token: "t2", label: "b" }),
    ]);

    const pairings = await store.listPairings();
    expect(pairings.map((p) => p.token).sort()).toEqual(["t1", "t2"]);
  });
});

describe("consumePairingCode / validateToken", () => {
  it("adiciona pairing e valida o token retornado", async () => {
    const pairing = await freshPairing();
    const code = pairing.ensurePairingCode();
    const result = await pairing.consumePairingCode(code, "orbasy");
    if (result === null) throw new Error("pareamento deveria ter sucesso");

    const matched = await pairing.validateToken(result.token);
    expect(matched?.label).toBe("orbasy");
  });

  it("substitui o pairing de mesmo label (mata órfão) e mantém labels distintos", async () => {
    const pairing = await freshPairing();

    const first = await pairing.consumePairingCode(
      pairing.ensurePairingCode(),
      "orbasy",
    );
    const second = await pairing.consumePairingCode(
      pairing.ensurePairingCode(),
      "orbasy",
    );
    if (first === null || second === null) {
      throw new Error("pareamentos deveriam ter sucesso");
    }

    expect(await pairing.validateToken(first.token)).toBeNull();
    expect((await pairing.validateToken(second.token))?.label).toBe("orbasy");

    await pairing.consumePairingCode(pairing.ensurePairingCode(), "app-b");
    const store = await import("../config-store.js");
    const labels = (await store.listPairings()).map((p) => p.label).sort();
    expect(labels).toEqual(["app-b", "orbasy"]);
  });

  it("preserva a impressora ao re-parear o mesmo label", async () => {
    const pairing = await freshPairing();
    const store = await import("../config-store.js");

    const first = await pairing.consumePairingCode(
      pairing.ensurePairingCode(),
      "orbasy",
    );
    if (first === null) throw new Error("pareamento deveria ter sucesso");
    await store.setPrinterForToken(first.token, {
      kind: "spooler",
      name: "Epson TM-T20",
    });

    const second = await pairing.consumePairingCode(
      pairing.ensurePairingCode(),
      "orbasy",
    );
    if (second === null) throw new Error("re-pareamento deveria ter sucesso");

    const printer = await store.getPrinterForToken(second.token);
    expect(printer?.name).toBe("Epson TM-T20");
  });

  it("cap de tentativas: 5 códigos errados invalidam o código pendente", async () => {
    const pairing = await freshPairing();
    const code = pairing.ensurePairingCode();
    const wrong = code === "000000" ? "111111" : "000000";

    for (let i = 0; i < 5; i++) {
      expect(await pairing.consumePairingCode(wrong, "x")).toBeNull();
    }
    expect(await pairing.consumePairingCode(code, "x")).toBeNull();
  });
});

describe("revogação e impressora por token", () => {
  it("revoga só o token do chamador", async () => {
    const store = await freshStore();
    await store.loadConfig();
    await store.addOrReplacePairing({ token: "t1", label: "a" });
    await store.addOrReplacePairing({ token: "t2", label: "b" });

    await store.revokePairingByToken("t1");

    const tokens = (await store.listPairings()).map((p) => p.token);
    expect(tokens).toEqual(["t2"]);
  });

  it("guarda impressora por token (não compartilhada)", async () => {
    const store = await freshStore();
    await store.loadConfig();
    await store.addOrReplacePairing({ token: "t1", label: "a" });
    await store.addOrReplacePairing({ token: "t2", label: "b" });

    await store.setPrinterForToken("t1", { kind: "spooler", name: "P1" });
    await store.setPrinterForToken("t2", { kind: "spooler", name: "P2" });

    expect((await store.getPrinterForToken("t1"))?.name).toBe("P1");
    expect((await store.getPrinterForToken("t2"))?.name).toBe("P2");
  });
});
