const encoder = new TextEncoder();
async function aesKey(secret: string) {
  if (secret.length < 32) throw new Error("A criptografia do armazenamento não está configurada.");
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}
function base64(bytes: Uint8Array) { return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")); }
function bytes(value: string) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
export async function encryptR2Secret(value: string, secret: string, binding: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(binding) }, await aesKey(secret), encoder.encode(value));
  return `v1.${base64(iv)}.${base64(new Uint8Array(encrypted))}`;
}
export async function decryptR2Secret(value: string, secret: string, binding: string) {
  const [version, iv, ciphertext] = value.split(".");
  if (version !== "v1" || !iv || !ciphertext || bytes(iv).length !== 12) throw new Error("Credenciais de armazenamento inválidas. Reconecte seu R2.");
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv), additionalData: encoder.encode(binding) }, await aesKey(secret), bytes(ciphertext));
  return new TextDecoder().decode(decrypted);
}