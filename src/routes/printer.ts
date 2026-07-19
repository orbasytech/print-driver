import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { getRequestPairing, requireAuth } from "../middleware/auth.js";
import {
  clearPrinterForToken,
  getPrinterForToken,
  setPrinterForToken,
} from "../services/config-store.js";

const printerSchema = z.object({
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

export function printerRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    "/printer",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Get the default printer of the calling app",
        response: {
          200: z.object({
            success: z.literal(true),
            printer: printerSchema.nullable(),
          }),
        },
      },
    },
    async (request) => {
      const pairing = getRequestPairing(request);
      const printer = await getPrinterForToken(pairing.token);
      return {
        success: true as const,
        printer: printer ?? null,
      };
    },
  );

  server.put(
    "/printer",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Set the default printer of the calling app",
        body: printerSchema,
        response: {
          200: z.object({
            success: z.literal(true),
            printer: printerSchema,
          }),
        },
      },
    },
    async (request) => {
      const pairing = getRequestPairing(request);
      const printer = request.body;
      await setPrinterForToken(pairing.token, printer);
      return { success: true as const, printer };
    },
  );

  server.delete(
    "/printer",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Clear the default printer of the calling app",
        response: {
          200: z.object({
            success: z.literal(true),
          }),
          404: errorResponse,
        },
      },
    },
    async (request, reply) => {
      const pairing = getRequestPairing(request);
      const cleared = await clearPrinterForToken(pairing.token);
      if (!cleared) {
        return reply.status(404).send({
          success: false as const,
          error: {
            code: "NOT_CONFIGURED",
            message: "Nenhuma impressora configurada.",
          },
        });
      }
      return { success: true as const };
    },
  );
}
