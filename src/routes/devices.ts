import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { listPrinters } from "../services/usb.js";

const deviceSchema = z.object({
  vendorId: z.number().int(),
  productId: z.number().int(),
  serialNumber: z.string().optional(),
  manufacturer: z.string().optional(),
  product: z.string().optional(),
});

export function deviceRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    "/devices",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "List USB devices that look like printers (bulk OUT endpoint)",
        response: {
          200: z.object({
            success: z.literal(true),
            devices: z.array(deviceSchema),
          }),
        },
      },
    },
    async () => ({
      success: true as const,
      devices: await listPrinters(),
    }),
  );
}
