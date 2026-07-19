import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { getRequestPairing, requireAuth } from "../middleware/auth.js";
import { revokePairingByToken } from "../services/config-store.js";
import { consumePairingCode } from "../services/pairing.js";

const labelSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[\w .-]+$/u,
    "O label pode conter letras, números, espaço, ponto, hífen e underscore.",
  );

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
          label: labelSchema,
        }),
        response: {
          200: z.object({
            success: z.literal(true),
            token: z.string(),
            label: z.string(),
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
      const { code, label } = request.body;
      const result = await consumePairingCode(code, label);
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
        label: result.label,
      });
    },
  );

  server.delete(
    "/pair",
    {
      preHandler: requireAuth,
      schema: {
        tags: ["Driver"],
        summary: "Revoke the caller's own pairing token",
        response: {
          200: z.object({
            success: z.literal(true),
          }),
        },
      },
    },
    async (request, reply) => {
      const pairing = getRequestPairing(request);
      await revokePairingByToken(pairing.token);
      return reply.send({ success: true as const });
    },
  );
}
