import { ListObjectsV2Command, S3Client, type ListObjectsV2CommandOutput } from "@aws-sdk/client-s3";
import { FetchHttpHandler } from "@smithy/fetch-http-handler";
import type { R2ConnectInput } from "./r2";

export function r2Client(config: R2ConnectInput) {
  return new S3Client({
    region: "auto", endpoint: `https://${config.account_id}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.access_key_id, secretAccessKey: config.secret_access_key },
    requestHandler: new FetchHttpHandler({ requestTimeout: 30000 }), maxAttempts: 1,
  });
}
export async function sumR2Objects(list: (token?: string) => Promise<Pick<ListObjectsV2CommandOutput, "Contents" | "IsTruncated" | "NextContinuationToken">>) {
  let used = 0, token: string | undefined;
  const tokens = new Set<string>();
  do {
    const page = await list(token);
    for (const object of page.Contents ?? []) {
      const size = object.Size ?? 0;
      if (!Number.isSafeInteger(size) || size < 0 || !Number.isSafeInteger(used + size)) throw new Error("Não foi possível calcular o espaço do bucket com segurança.");
      used += size;
    }
    if (!page.IsTruncated) return used;
    token = page.NextContinuationToken;
    if (!token || tokens.has(token)) throw new Error("A consulta do espaço ficou incompleta. Tente atualizar novamente.");
    tokens.add(token);
  } while (token);
  return used;
}
export async function readR2Usage(config: R2ConnectInput) {
  const client = r2Client(config);
  try {
    return await sumR2Objects((token) => client.send(new ListObjectsV2Command({ Bucket: config.bucket_name, ...(token ? { ContinuationToken: token } : {}) })));
  } catch (error) {
    const code = error && typeof error === "object" && "$metadata" in error
      ? (error.$metadata as { httpStatusCode?: number }).httpStatusCode : undefined;
    if (code === 401 || code === 403) throw new Error("R2 recusou as credenciais. Confira as chaves S3 e a permissão de leitura de objetos neste bucket.", { cause: error });
    if (code === 404) throw new Error("Bucket R2 não encontrado. Confira o Account ID e o nome do bucket.", { cause: error });
    throw new Error("Não foi possível consultar o R2. Confira a conexão e as credenciais e tente novamente.", { cause: error });
  } finally { client.destroy(); }
}