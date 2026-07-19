// Bloqueia DNS rebinding: só aceita o header Host apontando para o loopback na
// porta do driver. O bind em si já é loopback (env.ts), mas o header Host é o
// que um domínio malicioso rebindado para 127.0.0.1 tentaria forjar.
export function isAllowedHost(
  host: string | undefined,
  port: number,
): boolean {
  if (!host) return false;
  return (
    host === `127.0.0.1:${port}` ||
    host === `localhost:${port}` ||
    host === `[::1]:${port}`
  );
}
