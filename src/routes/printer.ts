import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { loadConfig, updateConfig } from "../services/config-store.js";

const printerSchema = z.object({
  vendorId: z.number().int().nonnegative(),
  productId: z.number().int().nonnegative(),
  serialNumber: z.string().optional(),
  manufacturer: z.string().optional(),
  product: z.string().optional(),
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
        summary: "Get the currently configured default printer",
        response: {
          200: z.object({
            success: z.literal(true),
            printer: printerSchema.nullable(),
          }),
        },
      },
    },
    async () => {
      const config = await loadConfig();
      return {
        success: true as const,
        printer: config.defaultPrinter ?? null,
      };
    },
  );

  server.put(
    "/printer",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Set the default printer",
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
      const printer = request.body;
      await updateConfig({ defaultPrinter: printer });
      return { success: true as const, printer };
    },
  );

  server.delete(
    "/printer",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Clear the default printer",
        response: {
          200: z.object({
            success: z.literal(true),
          }),
          404: errorResponse,
        },
      },
    },
    async (_request, reply) => {
      const config = await loadConfig();
      if (!config.defaultPrinter) {
        return reply.status(404).send({
          success: false as const,
          error: {
            code: "NOT_CONFIGURED",
            message: "Nenhuma impressora configurada.",
          },
        });
      }
      const next = { ...config };
      delete next.defaultPrinter;
      await updateConfig(next);
      return { success: true as const };
    },
  );
}
