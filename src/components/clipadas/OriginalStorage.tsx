import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { HardDrive, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useStore, loadProjects, openProject } from "@/lib/clipadas-store";
import { r2Multipart } from "@/lib/r2-multipart.functions";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";

export function OriginalStorage() {
  const store = useStore(), client = useQueryClient(), call = useServerFn(r2Multipart);
  const project = store.projects.find((p) => p.id === store.projectId);
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false);
  const size = useQuery({ queryKey: ["original-storage", project?.id, project?.video_path, project?.original_deleted_at], enabled: !!project && project.video_storage === "r2" && !project.original_deleted_at, queryFn: async () => {
    if (!project) return 0;
    const { data, error } = await supabase.from("r2_uploads").select("file_size").eq("project_id", project.id).eq("object_key", project.video_path).eq("purpose", "source").eq("status", "complete").maybeSingle();
    if (error || !data) throw new Error("Não foi possível conferir o tamanho do original.");
    return data.file_size;
  } });
  async function remove() {
    if (!project) return;
    setBusy(true);
    try {
      await call({ data: { action: "delete_object", key: project.video_path, originalProjectId: project.id, confirmed: true } });
      window.dispatchEvent(new Event("clipadas:r2-usage-changed"));
      await client.invalidateQueries({ queryKey: ["r2-status"] });
      await loadProjects();
      const { data: latest } = await supabase.from("clipadas_projects").select("*").eq("id", project.id).single();
      if (latest) await openProject(latest);
      setConfirm(false); toast.success("Original excluído. Os cortes finalizados foram mantidos.");
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : "Não foi possível excluir o original."); }
    finally { setBusy(false); }
  }
  if (!project || project.video_storage !== "r2") return null;
  return <section aria-label="Espaço do vídeo original" className="border-b border-edge px-4 md:px-8 py-4 flex flex-wrap items-center gap-3">
    <HardDrive className="text-cyan w-5 h-5" /><div className="flex-1 min-w-0"><p className="text-sm font-semibold">Vídeo original · {project.original_deleted_at ? "Excluído" : size.isPending ? "Conferindo tamanho…" : size.error ? "Tamanho indisponível" : `${((size.data ?? 0) / 1024 / 1024).toFixed(1)} MB no R2`}</p><p className="text-xs text-muted-foreground mt-1">{project.original_deleted_at ? "Cortes finalizados preservados. Reedição do vídeo original indisponível." : project.video_name}</p>{size.error && <p role="alert" className="text-destructive text-xs">{size.error.message}</p>}</div>
    {!project.original_deleted_at && <Button variant="outline" className="text-destructive whitespace-normal h-auto min-h-10" disabled={busy || size.isPending} onClick={() => setConfirm(true)}><Trash2 />Excluir vídeo original (liberar espaço)</Button>}
    <AlertDialog open={confirm} onOpenChange={(value) => { if (!busy) setConfirm(value); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Excluir o vídeo original?</AlertDialogTitle><AlertDialogDescription>Os cortes finalizados continuarão no R2. O original será apagado permanentemente e não poderá mais ser reeditado ou usado para novos cortes. Trabalhos em andamento impedem a exclusão.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); void remove(); }}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}Excluir original</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}