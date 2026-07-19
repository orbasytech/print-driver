import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { getRequestPairing, requireAuth } from "../middleware/auth.js";
import { getPrinterForToken } from "../services/config-store.js";
import { getPrinterBackend, PrinterError } from "../platform/index.js";

const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

export function printRoutes(app: FastifyInstance) {
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: MAX_PAYLOAD_BYTES },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.post(
    "/print",
    {
      preHandler: requireAuth,
      bodyLimit: MAX_PAYLOAD_BYTES,
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const body: unknown = request.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        return reply.status(400).send({
          success: false,
          error: {
            code: "INVALID_PAYLOAD",
            message:
              "Envie os bytes ESC/POS com Content-Type application/octet-stream.",
          },
        });
      }

      const pairing = getRequestPairing(request);
      const printer = await getPrinterForToken(pairing.token);
      if (!printer) {
        return reply.status(400).send({
          success: false,
          error: {
            code: "NO_PRINTER",
            message:
              "Nenhuma impressora padrão configurada. Configure em Ajustes → Impressora.",
          },
        });
      }

      try {
        const backend = getPrinterBackend();
        await backend.sendBytes(printer, Uint8Array.from(body));
        return reply.send({ success: true, bytes: body.length });
      } catch (error) {
        if (error instanceof PrinterError) {
          const status =
            error.code === "NOT_FOUND"
              ? 404
              : error.code === "ACCESS_DENIED"
                ? 403
                : error.code === "BUSY"
                  ? 409
                  : 500;
          return reply.status(status).send({
            success: false,
            error: {
              code: error.code,
              message: error.message,
            },
          });
        }
        request.log.error(error, "Unexpected print failure");
        const message = error instanceof Error ? error.message : "Erro desconhecido";
        return reply.status(500).send({
          success: false,
          error: {
            code: "INTERNAL_ERROR",
            message: `Falha ao imprimir: ${message}`,
          },
        });
      }
    },
  );
}
