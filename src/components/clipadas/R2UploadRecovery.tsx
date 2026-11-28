import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PendingR2Upload } from "@/lib/r2-multipart";

export function R2UploadRecovery({ pending, busy, onSelect, onCancel }: { pending: PendingR2Upload; busy: boolean; onSelect: () => void; onCancel: () => void }) {
  return <section className="upload-panel p-4 space-y-3" aria-label="Envio interrompido detectado">
    <p className="font-semibold text-sm">Envio interrompido detectado</p>
    <p className="text-xs text-muted-foreground break-all">{pending.fileName} · {(pending.fileSize / 1024 / 1024).toFixed(1)} MB · {pending.complete ? "Vídeo enviado; falta salvar o projeto" : `${pending.completedParts.length} partes confirmadas`}</p>
    <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={onSelect}><RotateCcw />Retomar com o mesmo arquivo</Button><Button variant="ghost" disabled={busy} size="icon" title="Cancelar envio interrompido" aria-label="Cancelar envio interrompido" onClick={onCancel}><X /></Button></div>
  </section>;
}