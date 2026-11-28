import { describe, expect, it } from "vitest";
import { decryptR2Secret, encryptR2Secret } from "./r2-crypto.server";
import { R2_LIMIT_BYTES, r2CanUpload } from "./r2";
import { sumR2Objects } from "./r2.server";

const secret = "a".repeat(64);
describe("Cloudflare R2", () => {
  it("usa 9.126.805.504 bytes como limite seguro", () => expect(R2_LIMIT_BYTES).toBe(9126805504));
  it("bloqueia ao atingir exatamente 8,5 GB", () => { expect(r2CanUpload(true, R2_LIMIT_BYTES - 1)).toBe(true); expect(r2CanUpload(true, R2_LIMIT_BYTES)).toBe(false); });
  it("bloqueia quando o R2 não está conectado", () => expect(r2CanUpload(false, 0)).toBe(false));
  it("criptografa e só descriptografa para o mesmo usuário", async () => {
    const stored = await encryptR2Secret("chave-secreta", secret, "user-a");
    expect(stored).not.toContain("chave-secreta");
    await expect(decryptR2Secret(stored, secret, "user-a")).resolves.toBe("chave-secreta");
    await expect(decryptR2Secret(stored, secret, "user-b")).rejects.toThrow();
  });
  it("soma todas as páginas do bucket", async () => {
    const pages = [{ Contents: [{ Size: 10 }], IsTruncated: true, NextContinuationToken: "next" }, { Contents: [{ Size: 5 }], IsTruncated: false }];
    const tokens: (string | undefined)[] = [];
    await expect(sumR2Objects(async (token) => { tokens.push(token); const page = pages.shift(); if (!page) throw new Error("Missing test page"); return page; })).resolves.toBe(15);
    expect(tokens).toEqual([undefined, "next"]);
  });
  it("usa um IV diferente a cada criptografia", async () => {
    expect(await encryptR2Secret("credential", secret, "user-a")).not.toBe(await encryptR2Secret("credential", secret, "user-a"));
  });
  it("rejeita uma chave de criptografia errada", async () => {
    const value = await encryptR2Secret("credential", secret, "user-a");
    await expect(decryptR2Secret(value, "b".repeat(64), "user-a")).rejects.toThrow();
  });
  it("não considera completa uma listagem truncada sem próxima página", async () => {
    await expect(sumR2Objects(async () => ({ IsTruncated: true, Contents: [{ Size: 10 }] }))).rejects.toThrow();
  });
});