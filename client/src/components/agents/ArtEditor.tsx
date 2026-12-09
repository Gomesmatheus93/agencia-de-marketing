import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { Loader2, Paintbrush } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ArtStudio, type ArtTarget, type SvgSource } from "./ArtStudio";

// Pontos de entrada do Estúdio de arte (ArtStudio.tsx, estilo Canva) e o editor de legenda.

export type { ArtTarget, SvgSource };

/** Botão que abre o estúdio. */
export function ArtEditButton({ threadId, target, onSaved, className }: { threadId: number; target: ArtTarget; onSaved: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" className={className ?? "gap-1.5"} onClick={() => setOpen(true)}><Paintbrush className="h-3.5 w-3.5" />Editar arte</Button>
      {open && createPortal(<ArtStudio threadId={threadId} target={target} onClose={() => setOpen(false)} onSaved={onSaved} />, document.body)}
    </>
  );
}

/** Abre o estúdio de uma arte de agente sem botão próprio (quem chama controla quando abrir). */
export function AgentArtEditor({ threadId, target, onClose, onSaved }: { threadId: number; target: ArtTarget; onClose: () => void; onSaved: () => void }) {
  return createPortal(<ArtStudio threadId={threadId} target={target} onClose={onClose} onSaved={onSaved} />, document.body);
}

/** Abre o estúdio para qualquer SVG (tela cheia), ex.: mídia kit. */
export function SvgEditorModal({ source, onClose }: { source: SvgSource; onClose: () => void }) {
  return createPortal(<ArtStudio adapter={source} onClose={onClose} onSaved={() => {}} />, document.body);
}

// ─── Legenda ──────────────────────────────────────────────────────────────────

/** Editor da legenda e das hashtags (texto puro, sem IA). */
export function CaptionEditor({ threadId, caption, hashtags, onClose, onSaved }: { threadId: number; caption: string; hashtags: string[]; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(caption);
  const [tags, setTags] = useState(hashtags.join(" "));
  const save = trpc.agents.editCaption.useMutation({
    onSuccess: () => { toast.success("Legenda atualizada"); onSaved(); onClose(); },
    onError: (e) => toast.error(e.message),
  });
  const tagList = tags.split(/\s+/).map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith("#") ? t : `#${t}`));
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Editar legenda</DialogTitle></DialogHeader>
        <label className="block space-y-1 text-xs font-medium text-muted-foreground">Legenda
          <Textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} className="text-sm text-foreground" />
          <span className="block text-right">{text.length} / 2.200 caracteres</span>
        </label>
        <label className="block space-y-1 text-xs font-medium text-muted-foreground">Hashtags (separadas por espaço; até 5 é o recomendado)
          <Input value={tags} onChange={(e) => setTags(e.target.value)} className="text-sm text-foreground" />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
          <Button disabled={save.isPending || !text.trim()} onClick={() => save.mutate({ threadId, caption: text, hashtags: tagList })}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar legenda
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
