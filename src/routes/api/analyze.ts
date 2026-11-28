import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/analyze")({ server: { handlers: { POST: async ({ request }) => {
  const { handleAnalysis } = await import("@/lib/analyze.server");
  return handleAnalysis(request);
} } } });