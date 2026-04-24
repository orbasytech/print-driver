import type { FastifyReply, FastifyRequest } from "fastify";
import { validateToken } from "../services/pairing.js";

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const header = request.headers.authorization;
  if (!header || typeof header !== "string") {
    return reply.status(401).send({
      success: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Token de autenticação ausente. Pareie o driver com o app.",
      },
    });
  }
  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return reply.status(401).send({
      success: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Formato de token inválido. Use 'Bearer <token>'.",
      },
    });
  }
  const valid = await validateToken(token);
  if (!valid) {
    return reply.status(401).send({
      success: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Token inválido ou driver não pareado.",
      },
    });
  }
}
