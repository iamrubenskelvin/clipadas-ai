import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/components/clipadas/Auth";
import { loadProjects, openProject } from "@/lib/clipadas-store";

export function useProcessingJobs() {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ["processing-jobs", user?.id];
  const query = useQuery({ queryKey: key, enabled: !!user, staleTime: 10000, queryFn: async () => {
    const { data, error } = await supabase.from("processing_jobs").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) throw new Error("Não foi possível carregar a fila de processamento.");
    return data ?? [];
  } });
  useEffect(() => {
    if (!user) return;
    const queryKey = ["processing-jobs", user.id];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let subscribed = false;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => { void client.invalidateQueries({ queryKey }); }, 250); };
    void supabase.realtime.setAuth();
    const channel = supabase.channel(`processing:${user.id}`, { config: { private: true } }).on("broadcast", { event: "changed" }, refresh).subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      const cache = client.getQueryState(queryKey);
      if (subscribed || (cache && Date.now() - cache.dataUpdatedAt > 10000 && cache.fetchStatus !== "fetching")) refresh();
      subscribed = true;
    });
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [client, user?.id]);
  return query;
}

export async function refreshCompletedProject(projectId: string) {
  await loadProjects();
  const { data } = await supabase.from("clipadas_projects").select("*").eq("id", projectId).maybeSingle();
  if (data) await openProject(data);
}