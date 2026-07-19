import { describe, expect, it } from "vitest";
import { isAllowedHost } from "../host-guard.js";

const PORT = 17004;

describe("isAllowedHost", () => {
  it("aceita loopback na porta do driver", () => {
    expect(isAllowedHost("127.0.0.1:17004", PORT)).toBe(true);
    expect(isAllowedHost("localhost:17004", PORT)).toBe(true);
    expect(isAllowedHost("[::1]:17004", PORT)).toBe(true);
  });

  it("rejeita host ausente", () => {
    expect(isAllowedHost(undefined, PORT)).toBe(false);
    expect(isAllowedHost("", PORT)).toBe(false);
  });

  it("rejeita domínios externos (DNS rebinding)", () => {
    expect(isAllowedHost("evil.com", PORT)).toBe(false);
    expect(isAllowedHost("evil.com:17004", PORT)).toBe(false);
    expect(isAllowedHost("127.0.0.1", PORT)).toBe(false);
  });

  it("rejeita porta diferente", () => {
    expect(isAllowedHost("127.0.0.1:8080", PORT)).toBe(false);
    expect(isAllowedHost("localhost:80", PORT)).toBe(false);
  });
});
