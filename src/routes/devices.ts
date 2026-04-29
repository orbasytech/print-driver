import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { getPrinterBackend, PrinterError } from "../platform/index.js";

const deviceSchema = z.object({
  kind: z.literal("spooler"),
  name: z.string().min(1),
  manufacturer: z.string().optional(),
});

const errorResponse = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export function deviceRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    "/devices",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary:
          "Lista impressoras disponíveis no sistema de impressão do host (Spooler no Windows, CUPS no Linux)",
        response: {
          200: z.object({
            success: z.literal(true),
            devices: z.array(deviceSchema),
          }),
          500: errorResponse,
        },
      },
    },
    async (_request, reply) => {
      try {
        const backend = await getPrinterBackend();
        const devices = await backend.listPrinters();
        return { success: true as const, devices };
      } catch (error) {
        if (error instanceof PrinterError) {
          return reply.status(500).send({
            success: false as const,
            error: { code: error.code, message: error.message },
          });
        }
        throw error;
      }
    },
  );
}
