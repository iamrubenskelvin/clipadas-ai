import { describe, expect, it } from "vitest";
import { workerErrorDiagnostic } from "./processing-worker-errors.server";

describe("worker server diagnostics", () => {
  it("retains the real database cause, error code and stack", () => {
    const error = new Error("Não foi possível reservar espaço", { cause: { message: "duplicate key value", code: "23505" } });
    expect(workerErrorDiagnostic(error)).toMatchObject({ name: "Error", message: error.message, stack: expect.stringContaining("Não foi possível reservar espaço"), cause: { message: "duplicate key value", code: "23505" } });
  });
  it("records R2 status without serializing SDK requests or credentials", () => {
    const error = Object.assign(new Error("AccessDenied"), { $metadata: { httpStatusCode: 403 }, request: { secretAccessKey: "private-value" } });
    expect(workerErrorDiagnostic(error)).toMatchObject({ message: "AccessDenied", httpStatusCode: 403 });
    expect(JSON.stringify(workerErrorDiagnostic(error))).not.toContain("private-value");
  });
  it("redacts configured secrets, bearer tokens, credential fields and signed URLs", () => {
    const message = "key=configured-secret Bearer private-token secret_access_key=private-value https://bucket.example/video?X-Amz-Signature=signature";
    const result = JSON.stringify(workerErrorDiagnostic(new Error(message), ["configured-secret"]));
    for (const secret of ["configured-secret", "private-token", "private-value", "signature", "bucket.example"]) expect(result).not.toContain(secret);
    expect(result).toContain("[redacted]");
  });
});