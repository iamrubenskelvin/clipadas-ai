// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { data?: unknown; error?: { message: string; code?: string } | null };
const calls = { upload: [] as string[], download: [] as string[], remove: [] as string[], db: [] as string[] };
let uploadReplies: Reply[] = [], downloadReplies: Reply[] = [], dbReply: (table: string, op: string, n: number) => Reply = () => ({ data: null, error: null });
const cut = (message = "Failed to fetch"): Reply => ({ data: null, error: Object.assign(new Error(message), {}) });

vi.mock("sonner", () => ({ toast: { loading: vi.fn(), error: vi.fn(), dismiss: vi.fn(), success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const query = (table: string) => {
    let op = "";
    const chain: Record<string, unknown> = {};
    for (const name of ["insert", "select", "update", "upsert", "eq", "order", "limit", "single", "maybeSingle"]) chain[name] = () => { if (!op) op = name; return chain; };
    chain["then"] = (resolve: (value: Reply) => unknown, reject: (reason: unknown) => unknown) => { calls.db.push(`${table}.${op}`); return Promise.resolve(dbReply(table, op, calls.db.filter((c) => c === `${table}.${op}`).length)).then(resolve, reject); };
    return chain;
  };
  return { supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }), getSession: async () => ({ data: { session: { access_token: "token" } } }) },
    from: query,
    storage: { from: () => ({
      upload: async (path: string) => { calls.upload.push(path); return uploadReplies.shift() ?? { data: {}, error: null }; },
      download: async (path: string) => { calls.download.push(path); return downloadReplies.shift() ?? { data: new Blob(["x"]), error: null }; },
      remove: async (paths: string[]) => { calls.remove.push(...paths); return { error: null }; },
    }) },
  } };
});

import { analyzeProject, loadWatermarkImage, openProject, resetStore, uploadProject, uploadWatermarkImage } from "./clipadas-store";
import { toast } from "sonner";

const project = { id: "p1", user_id: "user-1", channel: "canal", video_path: "user-1/p1/video", video_name: "video.mp4", duration: 60, cues: [], clips: [], created_at: "", updated_at: "" } as never;
const video = () => new File(["v"], "video.mp4", { type: "video/mp4" });
const clip = { id: "c1", title: "Corte", start: 1, end: 20, captions: [] };
const stream = (lines: string[], breakAfter = false) => new Response(new ReadableStream<Uint8Array>({ start(controller) { for (const line of lines) controller.enqueue(new TextEncoder().encode(line + "\n")); if (breakAfter) controller.error(new TypeError("network error")); else controller.close(); } }), { status: 200 });

beforeEach(() => {
  calls.upload = []; calls.download = []; calls.remove = []; calls.db = []; uploadReplies = []; downloadReplies = [];
  dbReply = (table, op) => table === "clipadas_projects" && op === "insert" ? { data: project, error: null } : { data: null, error: null };
  vi.stubGlobal("setTimeout", (run: () => void) => { queueMicrotask(run); return 0; });
  URL.createObjectURL = () => "blob:local"; URL.revokeObjectURL = () => {};
  vi.stubGlobal("Image", class { src = ""; async decode() {} });
  vi.mocked(toast.loading).mockClear(); vi.mocked(toast.error).mockClear();
  resetStore();
});

describe("envio do vídeo", () => {
  it("reenvia para o mesmo caminho após quedas e cria um único projeto", async () => {
    uploadReplies = [cut(), cut("network error")]; const steps: string[] = [];
    await uploadProject(video(), 60, [], "canal", (step) => steps.push(step));
    expect(calls.upload).toHaveLength(3); expect(new Set(calls.upload).size).toBe(1);
    expect(calls.db.filter((c) => c === "clipadas_projects.insert")).toHaveLength(1);
    expect(steps).toEqual(["Conexão interrompida; reenviando o vídeo (tentativa 2 de 3)", "Conexão interrompida; reenviando o vídeo (tentativa 3 de 3)"]);
  });
  it("aproveita o arquivo que chegou na tentativa cortada, sem segunda cópia", async () => {
    uploadReplies = [cut(), { data: null, error: { message: "The resource already exists" } }];
    await expect(uploadProject(video(), 60, [], "canal")).resolves.toBeTypeOf("string");
    expect(calls.upload).toHaveLength(2); expect(calls.remove).toHaveLength(0);
  });
  it("não cria um segundo projeto quando o primeiro salvamento chegou ao servidor", async () => {
    dbReply = (table, op, n) => table !== "clipadas_projects" ? { data: null, error: null } : op === "insert" ? (n === 1 ? { data: null, error: { message: "TypeError: Failed to fetch" } } : { data: null, error: { message: "duplicate key", code: "23505" } }) : op === "select" ? { data: project, error: null } : { data: null, error: null };
    await uploadProject(video(), 60, [], "canal");
    expect(calls.db.filter((c) => c === "clipadas_projects.insert")).toHaveLength(2); expect(calls.remove).toHaveLength(0);
  });
  it("após três quedas informa o erro real e não cria projeto", async () => {
    uploadReplies = [cut(), cut(), cut()];
    await expect(uploadProject(video(), 60, [], "canal")).rejects.toThrow(/Não foi possível salvar o vídeo: a conexão caiu durante o envio \(Failed to fetch\)/);
    expect(calls.upload).toHaveLength(3); expect(calls.db).not.toContain("clipadas_projects.insert");
  });
  it("não repete um erro que não é de conexão", async () => {
    uploadReplies = [{ data: null, error: { message: "The object exceeded the maximum allowed size" } }];
    await expect(uploadProject(video(), 60, [], "canal")).rejects.toThrow(/maximum allowed size/);
    expect(calls.upload).toHaveLength(1);
  });
});

describe("análise com IA", () => {
  const run = (steps: string[] = []) => analyzeProject("p1", new AbortController().signal, (step) => steps.push(step));
  it("pede a análise de novo quando a conexão cai antes de qualquer resultado", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(stream([JSON.stringify({ type: "result", clips: [clip] })]));
    vi.stubGlobal("fetch", fetchMock); const steps: string[] = [];
    await expect(run(steps)).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(steps).toContain("Conexão interrompida; retomando a análise (tentativa 2 de 3)");
  });
  it("usa os cortes já salvos pela análise cortada em vez de analisar duas vezes", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(stream([JSON.stringify({ type: "step", message: "Analisando" })], true));
    vi.stubGlobal("fetch", fetchMock);
    dbReply = (table, op) => table === "clipadas_projects" && op === "select" ? { data: { clips: [clip] }, error: null } : { data: null, error: null };
    await expect(run()).resolves.toEqual([clip]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("não repete uma recusa informada pelo servidor", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream([JSON.stringify({ type: "error", message: "Upstream network error" })]));
    vi.stubGlobal("fetch", fetchMock);
    await expect(run()).rejects.toThrow("Upstream network error");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("após três quedas informa o erro real", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(run()).rejects.toThrow(/A conexão caiu durante a análise \(Failed to fetch\)/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("reabertura do vídeo salvo", () => {
  it("tenta de novo e abre o vídeo, avisando a recuperação", async () => {
    downloadReplies = [cut(), cut()];
    await openProject(project);
    expect(calls.download).toEqual(["user-1/p1/video", "user-1/p1/video", "user-1/p1/video"]);
    expect(vi.mocked(toast.loading).mock.calls.map((c) => c[0])).toEqual(["Conexão interrompida; tentando abrir o vídeo de novo (tentativa 2 de 3)", "Conexão interrompida; tentando abrir o vídeo de novo (tentativa 3 de 3)"]);
  });
  it("após três quedas informa o erro real", async () => {
    downloadReplies = [cut(), cut(), cut()];
    await expect(openProject(project)).rejects.toThrow(/A conexão caiu ao abrir o vídeo salvo \(Failed to fetch\)/);
  });
});

describe("imagem da marca-d'água", () => {
  it("reenvia a imagem para o mesmo caminho", async () => {
    uploadReplies = [cut()];
    const sent = await uploadWatermarkImage(new File(["i"], "marca.png", { type: "image/png" }));
    expect(calls.upload).toHaveLength(2); expect(new Set(calls.upload).size).toBe(1); expect(sent.path).toBe(calls.upload[0]);
  });
  it("carrega a imagem depois de uma queda e permite nova tentativa após falhar", async () => {
    downloadReplies = [cut()];
    await expect(loadWatermarkImage("user-1/watermarks/a.png")).resolves.toBeTruthy();
    downloadReplies = [cut(), cut(), cut()];
    await expect(loadWatermarkImage("user-1/watermarks/b.png")).rejects.toThrow(/A conexão caiu ao carregar a imagem da marca-d'água \(Failed to fetch\)/);
    await expect(loadWatermarkImage("user-1/watermarks/b.png")).resolves.toBeTruthy();
  });
});
