type Diagnostic = { name?: string; message?: string; stack?: string; code?: string; httpStatusCode?: number; cause?: Diagnostic };

// Keep the causal error, not SDK request objects, credentials or signed URLs.
export function workerErrorDiagnostic(error: unknown, secrets: string[] = [], depth = 0): Diagnostic {
  const clean = (value: string) => {
    let text = value;
    for (const secret of secrets) if (secret) text = text.split(secret).join("[redacted]");
    return text.replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted URL]")
      .replace(/Bearer\s+[^\s"',;]+/gi, "Bearer [redacted]")
      .replace(/((?:secret[_ -]?(?:access[_ -]?)?key|access[_ -]?key[_ -]?id|authorization|lease[_ -]?token)\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]");
  };
  if (!error || typeof error !== "object") return { message: typeof error === "string" ? clean(error) : "Unknown worker error" };
  const item = error as Record<string, unknown>;
  const diagnostic: Diagnostic = {};
  for (const field of ["name", "message", "stack", "code"] as const) {
    if (typeof item[field] === "string") diagnostic[field] = clean(item[field]);
  }
  const metadata = item["$metadata"];
  if (metadata && typeof metadata === "object" && "httpStatusCode" in metadata && typeof metadata.httpStatusCode === "number") diagnostic.httpStatusCode = metadata.httpStatusCode;
  if (depth < 4 && item["cause"] !== undefined) diagnostic.cause = workerErrorDiagnostic(item["cause"], secrets, depth + 1);
  return diagnostic;
}