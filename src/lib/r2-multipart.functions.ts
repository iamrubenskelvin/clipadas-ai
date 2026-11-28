import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { multipartSchema, type MultipartAction } from "./r2-multipart";
import { handleR2Multipart } from "./r2-multipart.server";

export const r2Multipart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: MultipartAction) => multipartSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return handleR2Multipart(data, context.userId, context.supabase, supabaseAdmin, process.env["R2_ENCRYPTION_KEY"] ?? "");
  });
