import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { isPaired } from "../services/pairing.js";
import { CONTRACT_VERSION, DRIVER_VERSION } from "../version.js";

export function healthRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    "/health",
    {
      schema: {
        tags: ["Driver"],
        summary: "Health check / driver presence detection",
        response: {
          200: z.object({
            status: z.literal("ok"),
            name: z.literal("orbasy-print-driver"),
            version: z.string(),
            contractVersion: z.number(),
            paired: z.boolean(),
          }),
        },
      },
    },
    async () => ({
      status: "ok" as const,
      name: "orbasy-print-driver" as const,
      version: DRIVER_VERSION,
      contractVersion: CONTRACT_VERSION,
      paired: await isPaired(),
    }),
  );
}
