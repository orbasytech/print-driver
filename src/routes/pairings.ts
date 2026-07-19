import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import {
  listPairings,
  revokePairingByLabel,
} from "../services/config-store.js";

export function pairingsRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.get(
    "/pairings",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "List connected apps (never exposes tokens)",
        response: {
          200: z.object({
            success: z.literal(true),
            pairings: z.array(
              z.object({
                label: z.string(),
                createdAt: z.string(),
                lastUsedAt: z.string().optional(),
                printer: z
                  .object({
                    name: z.string(),
                    manufacturer: z.string().optional(),
                  })
                  .optional(),
              }),
            ),
          }),
        },
      },
    },
    async () => {
      const pairings = await listPairings();
      return {
        success: true as const,
        pairings: pairings.map((p) => ({
          label: p.label,
          createdAt: p.createdAt,
          ...(p.lastUsedAt ? { lastUsedAt: p.lastUsedAt } : {}),
          ...(p.printer
            ? {
                printer: {
                  name: p.printer.name,
                  ...(p.printer.manufacturer
                    ? { manufacturer: p.printer.manufacturer }
                    : {}),
                },
              }
            : {}),
        })),
      };
    },
  );

  server.delete(
    "/pairings/:label",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Revoke a connected app by label",
        params: z.object({ label: z.string().min(1) }),
        response: {
          200: z.object({ success: z.literal(true) }),
          404: z.object({
            success: z.literal(false),
            error: z.object({ code: z.string(), message: z.string() }),
          }),
        },
      },
    },
    async (request, reply) => {
      const revoked = await revokePairingByLabel(request.params.label);
      if (!revoked) {
        return reply.status(404).send({
          success: false as const,
          error: {
            code: "NOT_FOUND",
            message: "Nenhum app conectado com esse label.",
          },
        });
      }
      return reply.send({ success: true as const });
    },
  );
}
