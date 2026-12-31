import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Random token with hex body so "_" is always a safe field separator. */
export function randomToken(prefix: string, bytes = 24): string {
  return `${prefix}_${randomBytes(bytes).toString("hex")}`;
}

export function randomCode(prefix: string, bytes = 6): string {
  return `${prefix}_${randomBytes(bytes).toString("hex")}`;
}

/** `wkt_<code>_<secret>` -> `wkt_<code>`; `wrt_<hex>` -> `wrt_<first 12 hex>`. */
export function tokenPrefix(token: string): string {
  if (token.startsWith("wkt_")) {
    return token.split("_").slice(0, 2).join("_");
  }
  return token.slice(0, 16);
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function checksum(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}
