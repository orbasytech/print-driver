import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { clearPairingState } from "../services/config-store.js";
import { consumePairingCode, rotatePairingCode } from "../services/pairing.js";

export function pairRoutes(app: FastifyInstance) {
  const server = app.withTypeProvider<ZodTypeProvider>();

  server.post(
    "/pair",
    {
      schema: {
        tags: ["Driver"],
        summary: "Exchange pairing code for a long-lived token",
        body: z.object({
          code: z
            .string()
            .regex(/^\d{6}$/u, "O código deve ter 6 dígitos numéricos."),
        }),
        response: {
          200: z.object({
            success: z.literal(true),
            token: z.string(),
          }),
          401: z.object({
            success: z.literal(false),
            error: z.object({
              code: z.string(),
              message: z.string(),
            }),
          }),
        },
      },
    },
    async (request, reply) => {
      const { code } = request.body;
      const result = await consumePairingCode(code);
      if (!result) {
        return reply.status(401).send({
          success: false as const,
          error: {
            code: "INVALID_CODE",
            message:
              "Código inválido ou expirado. Verifique o código exibido pelo driver e tente novamente.",
          },
        });
      }
      return reply.send({
        success: true as const,
        token: result.token,
      });
    },
  );

  server.delete(
    "/pair",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Revoke the current auth token and rotate the pairing code",
        response: {
          200: z.object({
            success: z.literal(true),
          }),
        },
      },
    },
    async (_request, reply) => {
      await clearPairingState();
      rotatePairingCode();
      return reply.send({ success: true as const });
    },
  );
}
