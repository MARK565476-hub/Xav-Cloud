import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CancelledError, handlers } from "../../worker/handlers";

const dummyContext = {
  signal: new AbortController().signal,
  progress: async () => undefined,
};

describe("worker handlers", () => {
  it("echoes messages", async () => {
    await expect(handlers.echo({ message: "hello" })).resolves.toEqual({
      message: "hello",
      length: 5,
    });
  });

  it("computes sha256", async () => {
    const result = (await handlers.sha256({ text: "xav" })) as { digest: string };
    expect(result.digest).toBe(createHash("sha256").update("xav").digest("hex"));
  });

  it("counts words", async () => {
    const result = (await handlers.wordcount({ text: "one cloud distributed power" })) as {
      words: number;
    };
    expect(result.words).toBe(4);
  });

  it("computes fibonacci without recursion", async () => {
    const result = (await handlers.fibonacci({ n: 10 })) as { value: string };
    expect(result.value).toBe("55");
  });

  it("runs a bounded cpu benchmark", async () => {
    const result = (await handlers["cpu-benchmark"]({ iterations: 1000 }, dummyContext)) as {
      iterations: number;
    };
    expect(result.iterations).toBe(1000);
  });

  it("aborts sleep when cancelled", async () => {
    const controller = new AbortController();
    const promise = handlers.sleep(
      { seconds: 10 },
      {
        signal: controller.signal,
        progress: async () => undefined,
      },
    );
    controller.abort();
    await expect(promise).rejects.toBeInstanceOf(CancelledError);
  });
});
