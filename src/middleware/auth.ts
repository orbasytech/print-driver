import type { FastifyReply, FastifyRequest } from "fastify";
import { validateToken } from "../services/pairing.js";
import type { Pairing } from "../services/config-store.js";

declare module "fastify" {
  interface FastifyRequest {
    pairing?: Pairing;
  }
}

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
  const pairing = await validateToken(token);
  if (!pairing) {
    return reply.status(401).send({
      success: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Token inválido ou driver não pareado.",
      },
    });
  }
  request.pairing = pairing;
}

export function getRequestPairing(request: FastifyRequest): Pairing {
  if (!request.pairing) {
    throw new Error(
      "requireAuth precisa rodar antes de acessar request.pairing",
    );
  }
  return request.pairing;
}
