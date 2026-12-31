import { describe, expect, it } from "vitest";
import { checksum, randomToken, safeEqual, sha256, tokenPrefix } from "@/lib/crypto";

describe("token helpers", () => {
  it("splits worker token prefixes safely", () => {
    const token = "wkt_abc123_def456";
    expect(tokenPrefix(token)).toBe("wkt_abc123");
  });

  it("keeps registration and API key prefixes short", () => {
    const token = randomToken("wrt", 24);
    expect(token.startsWith("wrt_")).toBe(true);
    expect(tokenPrefix(token)).toHaveLength(16);
    expect(tokenPrefix("xk_0123456789abcdef")).toBe("xk_0123456789abc");
  });

  it("generates unique tokens", () => {
    expect(randomToken("xss")).not.toBe(randomToken("xss"));
  });

  it("hashes deterministically and compares in constant time", () => {
    expect(sha256("a")).toBe(sha256("a"));
    expect(safeEqual(sha256("a"), sha256("a"))).toBe(true);
    expect(safeEqual(sha256("a"), sha256("b"))).toBe(false);
    expect(checksum(Buffer.from("x"))).toBe(sha256("x"));
  });
});
