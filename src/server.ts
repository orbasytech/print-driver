import { env } from "./config/env.js";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import {
  serializerCompiler,
  validatorCompiler,
  isResponseSerializationError,
} from "fastify-type-provider-zod";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { ZodError } from "zod";

import { healthRoutes } from "./routes/health.js";
import { homeRoutes } from "./routes/home.js";
import { pairRoutes } from "./routes/pair.js";
import { pairingsRoutes } from "./routes/pairings.js";
import { deviceRoutes } from "./routes/devices.js";
import { printerRoutes } from "./routes/printer.js";
import { printRoutes } from "./routes/print.js";
import {
  clearAllPairings,
  flushConfig,
  getAllowedOrigins,
  getConfigPath,
  loadConfig,
} from "./services/config-store.js";
import { ensureAutostart } from "./services/autostart.js";
import { openInBrowser } from "./services/open-browser.js";
import { ensurePairingCode, isPaired } from "./services/pairing.js";
import { isAllowedHost } from "./middleware/host-guard.js";
import { DRIVER_VERSION } from "./version.js";

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "development" ? "debug" : "info",
      transport:
        env.NODE_ENV === "development"
          ? {
              target: "pino-pretty",
              options: {
                translateTime: "HH:MM:ss",
                ignore: "pid,hostname",
                colorize: true,
              },
            }
          : undefined,
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook("onRequest", async (request, reply) => {
    if (!isAllowedHost(request.headers.host, env.PORT)) {
      return reply.status(403).send({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Host não permitido.",
        },
      });
    }
  });

  app.setErrorHandler((err, request, reply) => {
    if (isResponseSerializationError(err)) {
      request.log.error(
        { method: err.method, url: err.url, cause: err.cause },
        "Response serialization error",
      );
      return reply.status(500).send({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Response doesn't match the schema",
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.status(400).send({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: err.errors.map((e) => ({
            path: e.path.join("."),
            message: e.message,
          })),
        },
      });
    }

    if (
      typeof err === "object" &&
      err !== null &&
      "validation" in err &&
      err.validation
    ) {
      return reply.status(400).send({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: err.validation,
        },
      });
    }

    request.log.error(err);

    const message =
      env.NODE_ENV === "production"
        ? "Internal server error"
        : err instanceof Error
          ? err.message
          : "Unknown error";

    const statusCode =
      typeof err === "object" &&
      err !== null &&
      "statusCode" in err &&
      typeof err.statusCode === "number"
        ? err.statusCode
        : 500;

    return reply.status(statusCode).send({
      success: false,
      error: { code: "INTERNAL_ERROR", message },
    });
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      getAllowedOrigins()
        .then((origins) => cb(null, origins.includes(origin)))
        .catch(() => cb(null, false));
    },
    credentials: false,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  });

  homeRoutes(app);
  healthRoutes(app);
  pairRoutes(app);
  pairingsRoutes(app);
  deviceRoutes(app);
  printerRoutes(app);
  printRoutes(app);

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      success: false,
      error: {
        code: "NOT_FOUND",
        message: `Route ${request.method} ${request.url} not found`,
      },
    }),
  );

  return app;
}

function printBanner(code: string | null): void {
  const homeUrl = `http://${env.HOST}:${env.PORT}/`;
  const lines = [
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "🖨  Orbasy Print Driver",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `📡 Escutando em ${homeUrl}`,
    `🔧 Config: ${getConfigPath()}`,
  ];
  if (code) {
    lines.push("");
    lines.push(`🔑 Código de pareamento: ${code}`);
    lines.push(`   Abra ${homeUrl} no navegador para visualizá-lo,`);
    lines.push("   ou informe diretamente no Orbasy Notas (Configurações → Impressão).");
    lines.push("   (Válido por 5 minutos.)");
  } else {
    lines.push("✅ Driver já pareado.");
  }
  lines.push("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  lines.push("");
  console.log(lines.join("\n"));
}

async function handleCliFlags(): Promise<boolean> {
  const args = process.argv.slice(2);
  if (args.includes("--reset-pairing")) {
    await clearAllPairings();
    console.log(
      "Pareamento apagado (todos os tokens e impressoras). Reinicie o driver para gerar um novo código.",
    );
    return true;
  }
  if (args.includes("--version") || args.includes("-v")) {
    console.log(`orbasy-print-driver ${DRIVER_VERSION}`);
    return true;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      [
        "Orbasy Print Driver",
        "",
        "Uso: orbasy-print-driver [flags]",
        "",
        "  --reset-pairing   Apaga o token de pareamento e gera um novo código.",
        "  --no-open         Não abre o navegador automaticamente ao iniciar.",
        "  --version, -v     Exibe a versão.",
        "  --help, -h        Exibe esta ajuda.",
      ].join("\n"),
    );
    return true;
  }
  return false;
}

let appInstance: FastifyInstance | undefined;

async function start(): Promise<void> {
  if (await handleCliFlags()) return;

  try {
    await ensureAutostart();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Autostart registration failed: ${message}`);
  }

  try {
    const app = await buildApp();
    appInstance = app;

    await app.listen({ host: env.HOST, port: env.PORT });

    await loadConfig();
    const paired = await isPaired();
    const code = paired ? null : ensurePairingCode();
    printBanner(code);

    const isServiceMode = process.env.ORBASY_SERVICE_MODE === "1";
    if (!paired && !process.argv.includes("--no-open") && !isServiceMode) {
      openInBrowser(`http://${env.HOST}:${env.PORT}/`);
    }
  } catch (error) {
    console.error("Falha ao iniciar driver:", error);
    process.exit(1);
  }
}

const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM"];
signals.forEach((signal) => {
  process.on(signal, () => {
    const run = async () => {
      console.log(`\n${signal} recebido. Encerrando...`);
      if (appInstance) await appInstance.close();
      await flushConfig();
      process.exit(0);
    };
    run().catch((err) => {
      console.error("Erro no shutdown:", err);
      process.exit(1);
    });
  });
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection em:", promise, "reason:", reason);
});

void start();

export default buildApp;
