import { createHash } from "node:crypto";

export interface HandlerContext {
  signal: AbortSignal;
  progress: (percent: number, message?: string) => Promise<void>;
}

export type JobHandler = (
  payload: Record<string, unknown>,
  context: HandlerContext,
) => Promise<unknown>;

export class CancelledError extends Error {
  constructor(message = "Job cancelled") {
    super(message);
    this.name = "CancelledError";
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new CancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new CancelledError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Fixed, auditable handlers. Never add a handler that runs shell commands,
 * evaluates code, or reads arbitrary files.
 */
export const handlers = {
  async echo(payload: { message: string }) {
    return { message: payload.message, length: payload.message.length };
  },

  async sleep(payload: { seconds: number }, context: HandlerContext) {
    const totalMs = payload.seconds * 1000;
    const started = Date.now();
    while (Date.now() - started < totalMs) {
      const elapsed = Date.now() - started;
      await context.progress(Math.min(95, Math.round((elapsed / totalMs) * 100)), `Slept ${(elapsed / 1000).toFixed(1)}s`);
      await sleep(Math.min(1000, totalMs - elapsed), context.signal);
    }
    await context.progress(100, "Sleep complete");
    return { sleptSeconds: payload.seconds };
  },

  async sha256(payload: { text: string }) {
    return {
      digest: createHash("sha256").update(payload.text, "utf8").digest("hex"),
      bytes: Buffer.byteLength(payload.text, "utf8"),
    };
  },

  async wordcount(payload: { text: string }) {
    const words = payload.text.trim().split(/\s+/).filter(Boolean);
    return {
      words: words.length,
      characters: payload.text.length,
      charactersNoSpaces: payload.text.replace(/\s/g, "").length,
    };
  },

  async fibonacci(payload: { n: number }) {
    let a = 0;
    let b = 1;
    for (let index = 0; index < payload.n; index += 1) {
      const next = a + b;
      a = b;
      b = next;
    }
    return { n: payload.n, value: String(a) };
  },

  async "cpu-benchmark"(
    payload: { iterations: number },
    context: HandlerContext,
  ) {
    let checksum = 0;
    const total = payload.iterations;
    const chunk = Math.max(1000, Math.floor(total / 20));
    for (let index = 0; index < total; index += 1) {
      checksum = (checksum + ((index * 2654435761) % 4294967296)) % 4294967296;
      if (index > 0 && index % chunk === 0) {
        if (context.signal.aborted) throw new CancelledError();
        await context.progress(Math.min(99, Math.round((index / total) * 100)));
      }
    }
    return { iterations: total, checksum };
  },
};

export type SupportedHandler = keyof typeof handlers;
