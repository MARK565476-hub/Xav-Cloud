import { describe, expect, it } from "vitest";
import { JOB_TYPES, isJobType, validateJobPayload } from "@/lib/job-types";

describe("job type validation", () => {
  it("lists the predefined job types", () => {
    expect(JOB_TYPES).toContain("echo");
    expect(JOB_TYPES).toContain("cpu-benchmark");
    expect(isJobType("echo")).toBe(true);
    expect(isJobType("shell")).toBe(false);
  });

  it("accepts a valid echo payload", () => {
    const result = validateJobPayload("echo", { message: "hello" });
    expect(result.ok).toBe(true);
  });

  it("rejects unknown fields and wrong types", () => {
    expect(validateJobPayload("echo", { message: 12 }).ok).toBe(false);
    expect(validateJobPayload("echo", {}).ok).toBe(false);
    expect(validateJobPayload("sleep", { seconds: 0 }).ok).toBe(false);
    expect(validateJobPayload("sleep", { seconds: 61 }).ok).toBe(false);
    expect(validateJobPayload("fibonacci", { n: 36 }).ok).toBe(false);
  });

  it("caps dangerous workloads", () => {
    expect(validateJobPayload("cpu-benchmark", { iterations: 5_000_001 }).ok).toBe(false);
    expect(validateJobPayload("sha256", { text: "x".repeat(100_001) }).ok).toBe(false);
  });

  it("applies documented defaults", () => {
    const result = validateJobPayload("cpu-benchmark", {});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.iterations).toBe(500_000);
  });
});
