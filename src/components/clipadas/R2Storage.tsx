import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Cloud, Loader2, RefreshCw, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { getR2Status, r2Manager, type R2Action } from "@/lib/r2.functions";
import { R2_LIMIT_BYTES, type R2Status } from "@/lib/r2";
import { useAuth } from "./Auth";

const gb = (bytes: number) => (bytes / 1024 ** 3).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function useR2Status() {
  const { user } = useAuth(), read = useServerFn(getR2Status), client = useQueryClient();
  useEffect(() => {
    const refresh = () => { if (user) void client.invalidateQueries({ queryKey: ["r2-status", user.id] }); };
    window.addEventListener("clipadas:r2-usage-changed", refresh);
    return () => window.removeEventListener("clipadas:r2-usage-changed", refresh);
  }, [user?.id, client]);
  return useQuery({ queryKey: ["r2-status", user?.id], queryFn: () => read(), enabled: !!user, staleTime: 30000, retry: false });
}
export function R2StorageButton() {
  const { user } = useAuth(), status = useR2Status(), client = useQueryClient(), manage = useServerFn(r2Manager);
  const [form, setForm] = useState({ account_id: "", bucket_name: "", access_key_id: "", secret_access_key: "" });
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  useEffect(() => { setForm({ account_id: "", bucket_name: "", access_key_id: "", secret_access_key: "" }); setError(null); }, [user?.id]);
  if (!user) return null;
  async function run(label: string, data: R2Action) {
    setBusy(label); setError(null);
    try { const next: R2Status = await manage({ data }); client.setQueryData(["r2-status", user?.id], next); if (data.action === "connect") setForm({ account_id: "", bucket_name: "", access_key_id: "", secret_access_key: "" }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Não foi possível concluir a ação."); }
    finally { setBusy(null); }
  }
  const value = status.data, percent = Math.min(100, ((value?.used_bytes ?? 0) / R2_LIMIT_BYTES) * 100);
  const field = (key: keyof typeof form, label: string, type = "text") => <label className="block text-[12px] text-muted-foreground">{label}<input aria-label={label} type={type} autoComplete={type === "password" ? "new-password" : "off"} value={form[key]} onChange={(e) => setForm((old) => ({ ...old, [key]: e.target.value }))} disabled={!!busy} className="mt-2 w-full h-11 border border-edge rounded-[14px] bg-background px-4 text-foreground text-[14px] outline-none" /></label>;
  return <Dialog><DialogTrigger asChild><Button variant="secondary" size="sm" title="Armazenamento Cloudflare R2" aria-label="Armazenamento Cloudflare R2"><Cloud /><span className="hidden sm:inline">R2</span></Button></DialogTrigger><DialogContent className="bg-panel border-edge rounded-[18px] max-w-[calc(100%-2rem)] sm:max-w-lg max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle className="font-display">Armazenamento Cloudflare R2</DialogTitle><DialogDescription>Seu bucket pessoal, com limite seguro para o plano gratuito.</DialogDescription></DialogHeader>
    {status.isLoading ? <Loader2 className="animate-spin text-cyan" /> : value?.connected ? <div className="space-y-4"><div className="upload-panel p-4"><p className="text-cyan text-sm font-semibold">Conectado</p><p className="font-semibold break-all">{value.bucket_name}</p></div><Progress value={percent} aria-label="Espaço usado no R2" /><p className="text-sm">{gb(value.used_bytes)} GB / 8,5 GB - Plano Gratuito Seguro</p><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><Button variant="outline" disabled={!!busy} onClick={() => void run("check", { action: "check_usage" })}>{busy === "check" ? <Loader2 className="animate-spin" /> : <RefreshCw />}Atualizar Espaço</Button><Button variant="ghost" className="border border-edge" disabled={!!busy} onClick={() => void run("disconnect", { action: "disconnect" })}><Unplug />Desconectar</Button></div></div>
      : <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run("connect", { action: "connect", ...form }); }}>{field("account_id", "Account ID")}{field("bucket_name", "Nome do Bucket")}{field("access_key_id", "Access Key ID")}{field("secret_access_key", "Secret Access Key", "password")}<Button type="submit" variant="vice" className="w-full rounded-full" disabled={!!busy || Object.values(form).some((item) => !item.trim())}>{busy ? <Loader2 className="animate-spin" /> : <Cloud />}Conectar e Validar R2</Button></form>}
    {(error || status.error) && <p role="alert" className="text-destructive text-sm">{error ?? status.error?.message}</p>}
  </DialogContent></Dialog>;
}