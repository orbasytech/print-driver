import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("production"),
  HOST: z
    .enum(["127.0.0.1", "::1", "localhost"], {
      errorMap: () => ({
        message:
          "HOST deve ser loopback (127.0.0.1, ::1 ou localhost). O driver nunca deve ficar exposto na LAN.",
      }),
    })
    .default("127.0.0.1"),
  PORT: z.string().transform(Number).default("17004"),
  ALLOWED_ORIGINS: z
    .string()
    .default(
      "https://orbasy.com.br,https://app.fiscal.orbasy.com.br,http://localhost:5173",
    ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid driver environment:", parsed.error.format());
  process.exit(1);
}

export const env = {
  ...parsed.data,
  allowedOrigins: parsed.data.ALLOWED_ORIGINS.split(",")
    .map((o) => o.trim())
    .filter(Boolean),
} as const;

export type Env = typeof env;
