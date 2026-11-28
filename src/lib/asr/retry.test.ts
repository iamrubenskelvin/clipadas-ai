import { describe, expect, it } from "vitest";
import { retryOnNetworkFailure } from "./retry";

describe("retryOnNetworkFailure", () => {
  it("retoma o download depois de uma queda de conexão", async () => {
    let calls = 0; const retries: number[] = [];
    const result = await retryOnNetworkFailure(async () => { if (++calls < 3) throw new TypeError("network error"); return "modelo"; }, (n) => retries.push(n), { waitMs: 0 });
    expect(result).toBe("modelo"); expect(calls).toBe(3); expect(retries).toEqual([2, 3]);
  });
  it("desiste após três quedas com uma mensagem clara", async () => {
    let calls = 0;
    await expect(retryOnNetworkFailure(async () => { calls++; throw new TypeError("Failed to fetch"); }, () => {}, { waitMs: 0 })).rejects.toThrow(/conexão caiu.*Failed to fetch/);
    expect(calls).toBe(3);
  });
  it("não repete falhas que não são de rede", async () => {
    let calls = 0;
    await expect(retryOnNetworkFailure(async () => { calls++; throw new Error("Unsupported model"); }, () => {}, { waitMs: 0 })).rejects.toThrow("Unsupported model");
    expect(calls).toBe(1);
  });
  it("não repete uma operação cancelada pelo usuário", async () => {
    const controller = new AbortController(); let calls = 0;
    await expect(retryOnNetworkFailure(async () => { calls++; controller.abort(); throw new TypeError("network error"); }, () => {}, { waitMs: 0, signal: controller.signal })).rejects.toThrow("network error");
    expect(calls).toBe(1);
  });
});
