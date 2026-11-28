import { streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";
import { selectionSchema } from "../analysis";

/** Adapts native Gateway events to the editor's existing analysis stream. */
export function createResponsesCall(
  request: Request,
  config: { model: "openai/gpt-6-astra" },
  messages: { role: "user"; content: string }[],
  instructions: string,
) {
  let text = "";
  let completed = false;
  const result = {
    fullStream: (async function* (): AsyncGenerator<{ type: string; error?: unknown }, void, unknown> {
      const stream = await streamResponse({
        model: config.model,
        input: messages,
        instructions,
        reasoning: { effort: "medium", summary: "auto" },
        include: ["reasoning.encrypted_content"],
        text: { format: { type: "json_schema", name: "clip_selections", schema: z.toJSONSchema(selectionSchema), strict: true } },
      }, { signal: request.signal, ...(request.headers.get("X-Lovable-AIG-Run-ID") ? { runId: request.headers.get("X-Lovable-AIG-Run-ID") ?? "" } : {}) });
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") text += event.delta;
        if (event.type === "response.refusal.done") throw new Error("A IA recusou a análise deste conteúdo.");
        if (event.type === "response.incomplete") throw new Error("A análise terminou incompleta. Seu vídeo continua salvo.");
        if (event.type === "response.completed") completed = true;
        yield { type: "progress" };
      }
      if (!completed) throw new Error("A análise terminou sem confirmação do serviço.");
      yield { type: "finish" };
    })(),
    get output() { return Promise.resolve(selectionSchema.parse(JSON.parse(text))); },
  };
  return { result };
}
