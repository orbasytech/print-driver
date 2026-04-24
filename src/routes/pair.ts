import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { consumePairingCode } from "../services/pairing.js";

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
}
