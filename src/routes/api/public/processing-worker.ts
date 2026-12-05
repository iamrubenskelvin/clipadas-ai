import { createFileRoute } from "@tanstack/react-router";
import { verifyWorkerToken, workerSchema } from "@/lib/processing-worker";

export const Route = createFileRoute("/api/public/processing-worker")({ server: { handlers: { POST: async ({ request }) => {
  const token = process.env["WORKER_AUTH_TOKEN"];
  if (!token) return Response.json({ message: "Processador não conectado." }, { status: 503 });
  if (!await verifyWorkerToken(request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "", token)) return Response.json({ message: "Não autorizado." }, { status: 401 });
  if (Number(request.headers.get("content-length") ?? 0) > 8 * 1024 * 1024) return Response.json({ message: "Conteúdo muito grande." }, { status: 413 });
  const raw = await request.text();
  if (raw.length > 8 * 1024 * 1024) return Response.json({ message: "Conteúdo muito grande." }, { status: 413 });
  let parsed: unknown; try { parsed = JSON.parse(raw); } catch { return Response.json({ message: "Conteúdo inválido." }, { status: 400 }); }
  const input = workerSchema.safeParse(parsed);
  if (!input.success) return Response.json({ message: "Atualização inválida." }, { status: 400 });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { handleProcessingWorker } = await import("@/lib/processing-worker.server");
  try { return await handleProcessingWorker(input.data, supabaseAdmin, process.env["R2_ENCRYPTION_KEY"] ?? ""); }
  catch (error) {
    const { workerErrorDiagnostic } = await import("@/lib/processing-worker-errors.server");
    console.error("[processing-worker] Callback failed", {
      job_id: input.data.job_id,
      action: input.data.action,
      ...(input.data.action === "multipart" ? { operation: input.data.operation.action } : {}),
      error: workerErrorDiagnostic(error, [token, process.env["R2_ENCRYPTION_KEY"] ?? ""]),
    });
    return Response.json({ message: "Não foi possível atualizar o trabalho. O progresso salvo foi preservado." }, { status: 500 });
  }
} } } });