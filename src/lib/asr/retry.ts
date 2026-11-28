/** True when a request or download was cut by the connection (Chrome, Firefox and Safari wordings). */
export function isNetworkFailure(failure: unknown): boolean {
  // Database errors arrive as plain objects with a message, not as Error instances.
  const message = failure && typeof failure === "object" && "message" in failure ? String(failure.message) : String(failure);
  return /network ?error|failed to fetch|load failed/i.test(message);
}

export interface RetryOptions {
  attempts?: number;
  waitMs?: number;
  /** A cancelled operation is never retried. */
  signal?: AbortSignal | undefined;
  /** Final message after the last attempt; receives the real error text. */
  giveUp?: (real: string) => string;
}

/** Re-runs an operation that was cut by the connection, up to a limit; any other failure is thrown at once. */
export async function retryOnNetworkFailure<T>(run: (attempt: number) => Promise<T>, onRetry: (attempt: number, attempts: number) => void, options: RetryOptions = {}): Promise<T> {
  const { attempts = 3, waitMs = 1500, signal, giveUp = (real) => `a conexão caiu e as ${attempts} tentativas falharam (${real}). Verifique a internet e tente de novo.` } = options;
  for (let attempt = 1; ; attempt++) {
    try { return await run(attempt); }
    catch (failure) {
      if (signal?.aborted || !isNetworkFailure(failure)) throw failure;
      if (attempt >= attempts) throw new Error(giveUp(failure instanceof Error ? failure.message : String(failure)));
      onRetry(attempt + 1, attempts);
      await new Promise((resolve) => setTimeout(resolve, waitMs * attempt));
      if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
    }
  }
}
