import AppLayout from "@/components/AppLayout";
import { CommentAutomationFields, commentAutomationReady, type CommentAutomationValue } from "@/components/CommentAutomationFields";
import { CollaboratorsInput } from "@/components/CollaboratorsInput";
import { TaskError, TaskHistory, TaskProgress, useAgentTask } from "@/components/agents/AgentTask";
import { ArtEditButton, CaptionEditor } from "@/components/agents/ArtEditor";
import { ModelPicker } from "@/components/agents/ModelPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { MUSIC_LIBRARY, MUSIC_LICENSE_NOTE, MUSIC_MOODS, musicById, type MusicMood } from "@shared/musicLibrary";
import { cn } from "@/lib/utils";
import { Bot, CalendarClock, Camera, Clapperboard, Copy, Download, GalleryHorizontal, ImageIcon, Loader2, Pencil, Send, Smartphone, Sparkles, Video } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type CarouselResult = {
  title: string;
  slides: Array<{ role: string; heading: string; body: string; imageUrl: string }>;
  caption: string; altText: string; hashtags: string[]; assumptions: string[];
};
type PostResult = {
  title: string; imageUrl: string; caption: string; firstComment: string | null; altText: string;
  hashtags: string[]; linterVerdict: "READY" | "REVIEW" | "FIX"; assumptions: string[];
};

/** Pauta deixada por outra tela (ex.: planejamento) para abrir já preenchida. */
function usePrefill(agentSlug: string) {
  const [value] = useState(() => {
    const key = `task_prefill_${agentSlug}`;
    const v = sessionStorage.getItem(key);
    if (v) sessionStorage.removeItem(key);
    return v ?? "";
  });
  return value;
}

async function download(url: string, name: string) {
  try {
    const blob = await (await fetch(url)).blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch {
    window.open(url, "_blank");
  }
}

/**
 * Vídeo: link direto pelo proxy da plataforma, que manda salvar como arquivo. O fetch
 * no S3 falhava (o player já deixou no cache a resposta sem CORS) e a aba de reserva,
 * aberta depois do await, era bloqueada como pop-up.
 */
function downloadVideo(url: string, name: string) {
  const a = document.createElement("a");
  a.href = `/api/video-proxy?url=${encodeURIComponent(url)}&download=${encodeURIComponent(name)}`;
  a.download = name;
  a.click();
}

/** Baixa o arquivo original; se o navegador bloquear o acesso direto, passa pelo proxy da plataforma. */
async function fetchOriginal(url: string): Promise<Blob> {
  try {
    const res = await fetch(url);
    if (res.ok) return await res.blob();
  } catch { /* tenta pelo proxy */ }
  const res = await fetch(`/api/image-proxy?url=${encodeURIComponent(url)}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Falha ao baixar ${url}`);
  return res.blob();
}

/**
 * Junta todas as artes num .zip. Os PNGs entram sem recompressão (STORE):
 * o arquivo dentro do zip é idêntico ao original, mesma qualidade e resolução.
 */
async function downloadZip(files: Array<{ url: string; name: string }>, zipName: string) {
  const id = toast.loading(`Preparando o zip com ${files.length} artes…`);
  try {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const blobs = await Promise.all(files.map((f) => fetchOriginal(f.url)));
    blobs.forEach((b, i) => zip.file(files[i].name, b, { compression: "STORE", binary: true }));
    const out = await zip.generateAsync({ type: "blob", compression: "STORE" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(out);
    a.download = zipName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast.success("Zip baixado", { id });
  } catch (e) {
    toast.error(`Não consegui montar o zip: ${(e as Error).message}`, { id });
  }
}

/** Nome de arquivo seguro a partir do título. */
function slug(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "artes";
}

function copy(text: string) {
  navigator.clipboard.writeText(text);
  toast.success("Copiado");
}

function CaptionBlock({ caption, hashtags, altText, firstComment, verdict, threadId, onSaved }: { caption: string; hashtags: string[]; altText: string; firstComment?: string | null; verdict?: string; threadId?: number | null; onSaved?: () => void }) {
  const full = hashtags.length ? `${caption}\n\n${hashtags.join(" ")}` : caption;
  const [editing, setEditing] = useState(false);
  return (
    <>
    {editing && threadId && <CaptionEditor threadId={threadId} caption={caption} hashtags={hashtags} onClose={() => setEditing(false)} onSaved={() => onSaved?.()} />}
    <Card><CardContent className="space-y-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Legenda</p>
        <div className="flex items-center gap-2">
          {verdict && <Badge variant="outline" className={cn(verdict === "READY" ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-400" : "border-amber-500/40 text-amber-700 dark:text-amber-400")}>revisão: {verdict === "READY" ? "pronta" : verdict === "REVIEW" ? "com ressalvas" : "corrigir"}</Badge>}
          {threadId && <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" />Editar</Button>}
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => copy(full)}><Copy className="h-3.5 w-3.5" />Copiar</Button>
        </div>
      </div>
      <p className="whitespace-pre-wrap text-sm leading-relaxed">{full}</p>
      {firstComment && <div className="rounded-lg bg-muted/50 p-3 text-sm"><p className="mb-1 text-xs font-medium text-muted-foreground">Primeiro comentário</p><p className="whitespace-pre-wrap">{firstComment}</p></div>}
      <div className="rounded-lg bg-muted/50 p-3 text-sm"><p className="mb-1 text-xs font-medium text-muted-foreground">Texto alternativo</p><p>{altText}</p></div>
    </CardContent></Card>
    </>
  );
}

function Shell({ agentLabel, title, description, active, children }: { agentLabel: string; title: string; description: string; active: string; children: React.ReactNode }) {
  return (
    <AppLayout activeModule={active}>
      <main className="min-h-screen p-4 md:p-8">
        <div className="mx-auto max-w-[1300px] space-y-6">
          <header>
            <Badge variant="outline" className="mb-2 border-primary/20 bg-primary/5 text-primary"><Bot className="mr-1.5 h-3 w-3" />{agentLabel}</Badge>
            <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>
          </header>
          {children}
        </div>
      </main>
    </AppLayout>
  );
}

// ─── Carrossel ────────────────────────────────────────────────────────────────

export function CreateCarousel() {
  const t = useAgentTask<CarouselResult>("carrossel");
  const prefill = usePrefill("carrossel");
  const [topic, setTopic] = useState(prefill);
  const [slides, setSlides] = useState(7);
  const [style, setStyle] = useState("auto");
  const [model, setModel] = useState("");
  const [notes, setNotes] = useState("");
  const [current, setCurrent] = useState(0);
  const result = t.result;
  useEffect(() => setCurrent(0), [t.threadId]);

  return (
    <Shell active="agentCarousel" agentLabel="Agente de Carrossel" title="Criar carrossel" description="O agente escreve o carrossel pela skill, desenha cada slide no visual da Alle, revisa as artes e entrega slides prontos para postar, com a legenda. As artes também ficam na galeria.">
      <Card><CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3"><p className="font-semibold">Pauta</p><TaskHistory tasks={t.tasks} threadId={t.threadId} onSelect={t.setThreadId} /></div>
        <Textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ex.: as 4 linhas da conta de luz que não são energia — ensinar a ler a fatura e mostrar onde a Alle ajuda a pagar menos" />
        <div className="grid gap-3 md:grid-cols-[120px_180px_260px_1fr_auto] md:items-end">
          <label className="space-y-1.5 text-sm"><span className="font-medium">Slides</span>
            <select value={slides} onChange={(e) => setSlides(Number(e.target.value))} className="h-9 w-full rounded-md border bg-background px-2">{[5, 6, 7, 8, 9, 10].map((n) => <option key={n}>{n}</option>)}</select>
          </label>
          <label className="space-y-1.5 text-sm"><span className="font-medium">Estilo</span>
            <select value={style} onChange={(e) => setStyle(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
              <option value="auto">Automático (alterna)</option><option value="roxo">Roxo</option><option value="laranja">Laranja</option><option value="claro">Claro</option>
            </select>
          </label>
          <div className="space-y-1.5 text-sm"><span className="font-medium">Modelo</span><ModelPicker value={model} onChange={setModel} /></div>
          <label className="space-y-1.5 text-sm"><span className="font-medium">Observações (opcional)</span><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-9" placeholder="Ex.: usar foto de telhado com painel; CTA para o WhatsApp" /></label>
          <Button className="gap-2" disabled={t.running || t.starting || topic.trim().length < 3} onClick={() => t.start({ topic, slides, style, model: model || undefined, notes: notes || undefined })}>
            {t.starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Criar carrossel
          </Button>
        </div>
      </CardContent></Card>

      {t.running && <TaskProgress agentName="Agente de Carrossel" activity={t.activity} startedAt={t.thread?.createdAt} />}
      {t.thread?.status === "failed" && <TaskError message={t.thread.lastError} />}
      {!t.thread && !t.running && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground"><GalleryHorizontal className="mx-auto mb-3 h-8 w-8 text-primary/60" />Descreva a pauta e clique em Criar carrossel.</div>}

      {result && !t.running && (
        <>
          <section className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
            <div className="space-y-3">
              <img src={result.slides[current]?.imageUrl} alt={result.slides[current]?.heading} className="w-full rounded-2xl border shadow-md" />
              <div className="flex gap-2 overflow-x-auto pb-1">
                {result.slides.map((s, i) => (
                  <button key={i} onClick={() => setCurrent(i)} className={cn("w-16 shrink-0 overflow-hidden rounded-lg border-2", i === current ? "border-primary" : "border-transparent opacity-70 hover:opacity-100")}>
                    <img src={s.imageUrl} alt="" className="w-full" />
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => download(result.slides[current].imageUrl, `slide-${current + 1}.png`)}><Download className="h-3.5 w-3.5" />Baixar este</Button>
                <Button size="sm" className="flex-1 gap-1.5" onClick={() => downloadZip(result.slides.map((s, i) => ({ url: s.imageUrl, name: `slide-${String(i + 1).padStart(2, "0")}.png` })), `${slug(result.title)}.zip`)}><Download className="h-3.5 w-3.5" />Baixar todos em .zip ({result.slides.length})</Button>
              </div>
              {t.threadId && <PublishPanel threadId={t.threadId} />}
              {t.threadId && <ArtEditButton key={current} threadId={t.threadId} target={{ kind: "slide", index: current }} onSaved={() => t.refetch()} className="w-full gap-1.5" />}
            </div>
            <div className="space-y-4">
              <Card><CardContent className="p-5">
                <p className="mb-3 font-semibold">{result.title}</p>
                <ol className="space-y-2 text-sm">
                  {result.slides.map((s, i) => (
                    <li key={i} className={cn("cursor-pointer rounded-lg p-2", i === current && "bg-accent")} onClick={() => setCurrent(i)}>
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{i + 1}/{result.slides.length} · {s.role}</span><b>{s.heading}</b>
                      {s.body && <p className="text-muted-foreground">{s.body}</p>}
                    </li>
                  ))}
                </ol>
              </CardContent></Card>
              <CaptionBlock caption={result.caption} hashtags={result.hashtags} altText={result.altText} threadId={t.threadId} onSaved={() => t.refetch()} />
            </div>
          </section>
        </>
      )}
    </Shell>
  );
}

// ─── Post ─────────────────────────────────────────────────────────────────────

export function CreatePost() {
  const t = useAgentTask<PostResult>("legendas");
  const prefill = usePrefill("legendas");
  const [topic, setTopic] = useState(prefill);
  const [format, setFormat] = useState("feed_4x5");
  const [model, setModel] = useState("");
  const [notes, setNotes] = useState("");
  const result = t.result;

  return (
    <Shell active="agentPost" agentLabel="Agente de Legendas" title="Criar post" description="O agente escreve e revisa a legenda pela skill, desenha a arte no visual da Alle e confere o resultado antes de entregar.">
      <Card><CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3"><p className="font-semibold">Pauta</p><TaskHistory tasks={t.tasks} threadId={t.threadId} onSelect={t.setThreadId} /></div>
        <Textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ex.: bandeira tarifária de novembro — quanto ela soma na conta e como se proteger" />
        <div className="grid gap-3 md:grid-cols-[180px_260px_1fr_auto] md:items-end">
          <label className="space-y-1.5 text-sm"><span className="font-medium">Formato</span>
            <select value={format} onChange={(e) => setFormat(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
              <option value="feed_4x5">Feed 4:5</option><option value="feed_1x1">Feed quadrado</option><option value="story_9x16">Stories 9:16</option>
            </select>
          </label>
          <div className="space-y-1.5 text-sm"><span className="font-medium">Modelo</span><ModelPicker value={model} onChange={setModel} /></div>
          <label className="space-y-1.5 text-sm"><span className="font-medium">Observações (opcional)</span><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-9" /></label>
          <Button className="gap-2" disabled={t.running || t.starting || topic.trim().length < 3} onClick={() => t.start({ topic, format, model: model || undefined, notes: notes || undefined })}>
            {t.starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Criar post
          </Button>
        </div>
      </CardContent></Card>

      {t.running && <TaskProgress agentName="Agente de Legendas" activity={t.activity} startedAt={t.thread?.createdAt} />}
      {t.thread?.status === "failed" && <TaskError message={t.thread.lastError} />}
      {!t.thread && !t.running && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground"><ImageIcon className="mx-auto mb-3 h-8 w-8 text-primary/60" />Descreva a pauta e clique em Criar post.</div>}

      {result && !t.running && (
        <>
          <section className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
            <div className="space-y-3">
              <img src={result.imageUrl} alt={result.altText} className="w-full rounded-2xl border shadow-md" />
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 gap-1.5" onClick={() => download(result.imageUrl, "post.png")}><Download className="h-3.5 w-3.5" />Baixar arte</Button>
                {t.threadId && <ArtEditButton threadId={t.threadId} target={{ kind: "post" }} onSaved={() => t.refetch()} className="flex-1 gap-1.5" />}
              </div>
              {t.threadId && <PublishPanel threadId={t.threadId} />}
            </div>
            <CaptionBlock caption={result.caption} hashtags={result.hashtags} altText={result.altText} firstComment={result.firstComment} verdict={result.linterVerdict} threadId={t.threadId} onSaved={() => t.refetch()} />
          </section>
        </>
      )}
    </Shell>
  );
}

// ─── Stories ──────────────────────────────────────────────────────────────────

type StickerType = "nenhum" | "enquete" | "caixa_de_perguntas" | "quiz" | "slider" | "link" | "contagem";
type StoriesResult = {
  title: string; goal: string; followUp: string; assumptions: string[];
  frames: Array<{
    role: "unico" | "abertura" | "meio" | "pergunta" | "fechamento"; imageUrl: string; onScreen: string; voiceover: string | null;
    sticker: { type: StickerType; prompt: string | null; options: string[] };
    replaceWithRealMedia: boolean; notes: string | null;
  }>;
};

const STICKER_LABEL: Record<StickerType, string> = {
  nenhum: "Sem figurinha", enquete: "Enquete", caixa_de_perguntas: "Caixa de perguntas", quiz: "Quiz",
  slider: "Slider", link: "Link", contagem: "Contagem regressiva",
};

/** Prévia da figurinha (no app ela é colocada pela equipe, na faixa que a arte deixou livre). */
function StickerMock({ sticker }: { sticker: StoriesResult["frames"][number]["sticker"] }) {
  const prompt = sticker.prompt ?? "";
  const box = "mx-auto w-[78%] rounded-xl bg-white text-center text-[9px] font-semibold text-neutral-900 shadow-lg";
  switch (sticker.type) {
    case "enquete":
      return (
        <div className={box}>
          <p className="px-2 py-1.5 leading-tight">{prompt}</p>
          <div className="flex border-t">{(sticker.options.length ? sticker.options : ["Sim", "Não"]).slice(0, 2).map((o, i) => <span key={i} className={cn("flex-1 py-1.5 text-[#7c00ae]", i === 0 && "border-r")}>{o}</span>)}</div>
        </div>
      );
    case "quiz":
      return (
        <div className={cn(box, "p-1.5")}>
          <p className="mb-1 leading-tight">{prompt}</p>
          {sticker.options.slice(0, 4).map((o, i) => <p key={i} className="mb-0.5 rounded-full bg-neutral-100 px-2 py-0.5 text-left font-medium">{String.fromCharCode(65 + i)}  {o}</p>)}
        </div>
      );
    case "caixa_de_perguntas":
      return (
        <div className={cn(box, "overflow-hidden")}>
          <p className="bg-gradient-to-r from-[#7c00ae] to-[#ff7300] px-2 py-2 leading-tight text-white">{prompt}</p>
          <p className="py-1.5 font-normal text-neutral-400">Digite algo…</p>
        </div>
      );
    case "slider":
      return (
        <div className={cn(box, "p-2")}>
          <p className="mb-1.5 leading-tight">{prompt}</p>
          <div className="relative h-1 rounded-full bg-gradient-to-r from-[#a23fd6] to-[#ff7300]"><span className="absolute -top-2 left-1/3 text-sm">⚡</span></div>
        </div>
      );
    case "link":
      return <div className="mx-auto w-fit rounded-full bg-white px-3 py-1 text-[9px] font-semibold text-[#7c00ae] shadow-lg">🔗 {prompt || "Saiba mais"}</div>;
    case "contagem":
      return (
        <div className={cn(box, "p-2")}>
          <p className="leading-tight">{prompt}</p>
          <p className="mt-1 font-mono text-[11px] text-[#7c00ae]">00 : 00 : 00</p>
        </div>
      );
    default:
      return null;
  }
}

function PhoneFrame({ frame, index, total }: { frame: StoriesResult["frames"][number]; index: number; total: number }) {
  return (
    <div className="relative w-full overflow-hidden rounded-[28px] border-[6px] border-neutral-900 bg-black shadow-xl" style={{ aspectRatio: "9 / 16" }}>
      <img src={frame.imageUrl} alt={frame.onScreen} className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-x-2 top-2 flex gap-1">
        {Array.from({ length: total }).map((_, i) => <span key={i} className={cn("h-0.5 flex-1 rounded-full", i <= index ? "bg-white" : "bg-white/40")} />)}
      </div>
      <div className="absolute left-2 top-4 flex items-center gap-1.5">
        <img src="/alle-avatar.png" alt="" className="h-5 w-5 rounded-full border border-white/60" />
        <span className="text-[9px] font-semibold text-white drop-shadow">alleenergia</span>
      </div>
      {frame.sticker.type !== "nenhum" && (
        // Só stories antigos: faixa y=1150–1480 de 1920. Os novos saem sem figurinha.
        <div className="absolute inset-x-0 flex items-center justify-center" style={{ top: `${(1150 / 1920) * 100}%`, height: `${(330 / 1920) * 100}%` }}>
          <div className="w-full"><StickerMock sticker={frame.sticker} /></div>
        </div>
      )}
    </div>
  );
}

const ROLE_LABEL = { unico: "Story único", abertura: "Abertura", meio: "Conteúdo", pergunta: "Pergunta", fechamento: "Fechamento" } as const;

export function CreateStories() {
  const t = useAgentTask<StoriesResult>("stories");
  const prefill = usePrefill("stories");
  const [topic, setTopic] = useState(prefill);
  const [frames, setFrames] = useState(3);
  const [notes, setNotes] = useState("");
  const result = t.result;

  // Postagem de cada quadro (agendado ou publicado), para mostrar embaixo do story.
  const framePosts = trpc.agents.storyFramePosts.useQuery({ threadId: t.threadId ?? 0 }, { enabled: Boolean(t.threadId) });
  return (
    <Shell active="agentStories" agentLabel="Agente de Stories" title="Criar stories" description="O agente monta a sequência do dia pela skill de stories, desenha cada quadro em 1080×1920 no visual da Alle, sem figurinha (a resposta vem pelo Direct). A prévia mostra como fica no celular.">
      <Card><CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3"><p className="font-semibold">Tema do dia</p><TaskHistory tasks={t.tasks} threadId={t.threadId} onSelect={t.setThreadId} /></div>
        <Textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ex.: a conta de outubro chegou mais cara — descobrir quem levou susto e puxar conversa no Direct" />
        <div className="grid gap-3 md:grid-cols-[160px_1fr_auto] md:items-end">
          <label className="space-y-1.5 text-sm"><span className="font-medium">Quadros</span>
            <select value={frames} onChange={(e) => setFrames(Number(e.target.value))} className="h-9 w-full rounded-md border bg-background px-2">{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n === 1 ? "1 (story único)" : n}</option>)}</select>
          </label>
          <label className="space-y-1.5 text-sm"><span className="font-medium">Observações (opcional)</span><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-9" placeholder="Ex.: usar caixa de perguntas; mencionar a collab com a @allpfit" /></label>
          <Button className="gap-2" disabled={t.running || t.starting || topic.trim().length < 3} onClick={() => t.start({ topic, frames, notes: notes || undefined })}>
            {t.starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Criar stories
          </Button>
        </div>
      </CardContent></Card>

      {t.running && <TaskProgress agentName="Agente de Stories" activity={t.activity} startedAt={t.thread?.createdAt} />}
      {t.thread?.status === "failed" && <TaskError message={t.thread.lastError} />}
      {!t.thread && !t.running && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground"><Smartphone className="mx-auto mb-3 h-8 w-8 text-primary/60" />Descreva o tema do dia e clique em Criar stories.</div>}

      {result && !t.running && (
        <>
          <section className="grid gap-4 md:grid-cols-2">
            <Card><CardContent className="p-5"><p className="text-xs font-medium uppercase tracking-wide text-primary">Objetivo</p><p className="mt-1 text-sm">{result.goal}</p></CardContent></Card>
            <Card><CardContent className="p-5"><p className="text-xs font-medium uppercase tracking-wide text-primary">Depois de postar</p><p className="mt-1 text-sm">{result.followUp}</p></CardContent></Card>
          </section>

          <div className="flex justify-end">
            <Button size="sm" className="gap-1.5" onClick={() => downloadZip(result.frames.map((f, i) => ({ url: f.imageUrl, name: `story-${String(i + 1).padStart(2, "0")}.png` })), `${slug(result.title)}.zip`)}>
              <Download className="h-3.5 w-3.5" />Baixar todos em .zip ({result.frames.length})
            </Button>
          </div>

          <section className="grid grid-cols-2 gap-5 pb-3 md:grid-cols-4">
            {result.frames.map((f, i) => (
              <div key={i} className="min-w-0 space-y-2">
                <PhoneFrame frame={f} index={i} total={result.frames.length} />
                <div className="space-y-1.5 text-center text-xs">
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <Badge variant="outline">{i + 1}. {ROLE_LABEL[f.role]}</Badge>
                    {f.sticker.type !== "nenhum" && <Badge variant="outline" className="border-primary/30 text-primary">{STICKER_LABEL[f.sticker.type]}</Badge>}
                  </div>
                  {f.replaceWithRealMedia && <p className="flex justify-center gap-1 rounded-md bg-amber-500/10 px-2 py-1 text-amber-700 dark:text-amber-300"><Camera className="h-3.5 w-3.5 shrink-0" />Ideal: gravar foto ou vídeo real da equipe</p>}
                  {f.voiceover && <p><b>Falar:</b> {f.voiceover}</p>}
                  {f.sticker.type !== "nenhum" && f.sticker.prompt && <p><b>Figurinha:</b> {f.sticker.prompt}{f.sticker.options.length ? ` (${f.sticker.options.join(" / ")})` : ""}</p>}
                  <div className="flex items-center justify-center gap-3">
                    <button className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => download(f.imageUrl, `story-${i + 1}.png`)}><Download className="h-3 w-3" />baixar</button>
                    {t.threadId && <ArtEditButton threadId={t.threadId} target={{ kind: "frame", index: i }} onSaved={() => t.refetch()} className="h-7 gap-1 px-2 text-xs" />}
                  </div>
                  {t.threadId && <StoryPostButtons threadId={t.threadId} index={i} state={framePosts.data?.[i]} onDone={() => framePosts.refetch()} />}
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </Shell>
  );
}

// ─── Vídeo com avatar (HeyGen) ────────────────────────────────────────────────

type VideoResult = {
  title: string;
  hooks: Array<{ text: string; score: number; why: string }>;
  script: string;
  wordCount: number;
  scenes: Array<{ time: string; speech: string; onScreen: string; broll: string | null }>;
  caption: string; hashtags: string[]; assumptions: string[];
  videos?: Array<{ id: number; url: string | null; avatarName: string; voiceId: string; createdAt: string; editedUrl?: string; editedAt?: string; edit?: { hook: string; cta: string; transition: boolean; dynamic?: boolean; musicId?: string | null; musicVolume?: number } }>;
};

/** A voz do HeyGen fala cerca de 2,3 palavras por segundo (mesma conta da skill alle-video). */
const speechSeconds = (text: string) => Math.round(text.trim().split(/\s+/).filter(Boolean).length / 2.3);

export function CreateVideoAgent() {
  const t = useAgentTask<VideoResult>("video-ia");
  const prefill = usePrefill("video-ia");
  const [topic, setTopic] = useState(prefill);
  const [duration, setDuration] = useState(30);
  const [notes, setNotes] = useState("");
  const [avatarId, setAvatarId] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [script, setScript] = useState("");
  const result = t.result;

  const { data: avatars = [], isLoading: loadingAvatars } = trpc.videos.getAccountAvatars.useQuery();
  const { data: voices = [] } = trpc.videos.getVoices.useQuery({ provider: "heygen", language: "Portuguese" });
  const avatar = avatars.find((a) => a.id === avatarId);
  useEffect(() => { if (!avatarId && avatars.length) setAvatarId(avatars[0].id); }, [avatars, avatarId]);
  // Ao trocar de avatar, usa a voz padrão dele (a equipe pode trocar depois).
  useEffect(() => { if (avatar?.defaultVoiceId) setVoiceId(avatar.defaultVoiceId); }, [avatar?.id]);
  useEffect(() => { setScript(result?.script ?? ""); }, [t.threadId, result?.script]);

  const attach = trpc.agents.attachVideo.useMutation({ onSuccess: () => t.refetch() });
  const generate = trpc.videos.generate.useMutation({
    onSuccess: (video) => {
      toast.success("Vídeo gerado e salvo.");
      if (t.threadId) attach.mutate({ threadId: t.threadId, script, video: { id: video.id, url: video.videoUrl ?? null, avatarName: avatar?.name ?? "", voiceId } });
    },
    onError: (e) => toast.error(e.message),
  });
  const canGenerate = Boolean(avatarId && voiceId && script.trim().length >= 10) && !generate.isPending;

  return (
    <Shell active="agentVideo" agentLabel="Agente de Vídeo IA" title="Criar vídeo com IA" description="O agente escreve o roteiro falado no estilo dos vídeos de referência da equipe. Você revisa, escolhe o avatar e a voz do HeyGen e gera o vídeo vertical, que fica salvo junto do roteiro.">
      <Card><CardContent className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3"><p className="font-semibold">Pauta</p><TaskHistory tasks={t.tasks} threadId={t.threadId} onSelect={t.setThreadId} /></div>
        <Textarea rows={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Ex.: a Ane explica em 30 segundos o que é energia digital e por que não precisa de obra" />
        <div className="space-y-1.5 text-sm">
          <span className="font-medium">Modelo e cenário</span>
          {!avatars.length && <p className="text-xs text-muted-foreground">{loadingAvatars ? "Carregando os avatares da conta HeyGen…" : "Nenhum avatar na conta HeyGen."}</p>}
          <div className="flex gap-3 overflow-x-auto pb-1">
            {avatars.map((a) => (
              <button key={a.id} type="button" onClick={() => setAvatarId(a.id)} className={cn("w-[132px] shrink-0 overflow-hidden rounded-xl border-2 text-left transition", avatarId === a.id ? "border-primary" : "border-transparent bg-muted/40 opacity-80 hover:opacity-100")}>
                {a.previewImageUrl ? <img src={a.previewImageUrl} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover" /> : <div className="aspect-[3/4] w-full bg-muted" />}
                <p className="px-2 py-1.5 text-xs font-medium leading-tight">{a.name}{a.type === "digital_twin" ? <span className="block font-normal text-muted-foreground">gêmeo digital</span> : null}</p>
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Novos cenários (podcast, academia, escritório…) são criados como looks do avatar no HeyGen e aparecem aqui sozinhos.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-[120px_260px_1fr_auto] md:items-end">
          <label className="space-y-1.5 text-sm"><span className="font-medium">Duração</span>
            <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="h-9 w-full rounded-md border bg-background px-2">{[15, 30, 45, 60].map((n) => <option key={n} value={n}>{n} s</option>)}</select>
          </label>
          <label className="space-y-1.5 text-sm"><span className="font-medium">Voz</span>
            <select value={voiceId} onChange={(e) => setVoiceId(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
              <option value="">Escolha a voz</option>
              {voices.map((v) => <option key={v.voice_id} value={v.voice_id}>{v.name}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm"><span className="font-medium">Observações (opcional)</span><Textarea rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-9" placeholder="Ex.: tom descontraído; terminar pedindo para comentar ENERGIA" /></label>
          <Button className="gap-2" disabled={t.running || t.starting || topic.trim().length < 3} onClick={() => t.start({ topic, durationSec: duration, avatarName: avatar?.name, notes: notes || undefined })}>
            {t.starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Criar roteiro
          </Button>
        </div>
      </CardContent></Card>

      {t.running && <TaskProgress agentName="Agente de Vídeo IA" activity={t.activity} startedAt={t.thread?.createdAt} />}
      {t.thread?.status === "failed" && <TaskError message={t.thread.lastError} />}
      {!t.thread && !t.running && <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground"><Clapperboard className="mx-auto mb-3 h-8 w-8 text-primary/60" />Descreva a pauta e clique em Criar roteiro.</div>}

      {result && !t.running && (
        <>
          {/* 1. Criação: fala + gerar (prioridade) e cenas ao lado */}
          <section className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Card><CardContent className="space-y-3 p-6">
              <div className="flex items-center justify-between gap-2">
                <p className="text-lg font-semibold">Fala do avatar</p>
                <Badge variant="outline">{script.trim().split(/\s+/).filter(Boolean).length} palavras · ~{speechSeconds(script)} s</Badge>
              </div>
              <Textarea rows={9} value={script} onChange={(e) => setScript(e.target.value)} className="text-[15px] leading-relaxed" />
              <p className="text-xs text-muted-foreground">É exatamente isto que a voz vai falar. Pode editar antes de gerar: números por extenso e sem símbolos.</p>
              <Button size="lg" className="w-full gap-2" disabled={!canGenerate} onClick={() => generate.mutate({ title: result.title, topic, script, accountAvatarId: avatarId, voiceId })}>
                {generate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
                {generate.isPending ? "Gerando no HeyGen… pode levar alguns minutos" : `Gerar vídeo no HeyGen${avatar ? ` com ${avatar.name}` : ""}`}
              </Button>
            </CardContent></Card>

            <Card><CardContent className="p-6">
              <p className="mb-3 font-semibold">Cenas</p>
              <ol className="space-y-2 text-sm">
                {result.scenes.map((s, i) => (
                  <li key={i} className="rounded-xl border p-3">
                    <p className="mb-1 font-mono text-xs text-muted-foreground">{s.time}</p>
                    <p>{s.speech}</p>
                    <p className="mt-1.5 text-xs"><b>Na tela:</b> {s.onScreen}</p>
                    {s.broll && <p className="text-xs text-muted-foreground"><b>B-roll:</b> {s.broll}</p>}
                  </li>
                ))}
              </ol>
            </CardContent></Card>
          </section>

          {/* 2. Vídeos gerados: largura inteira, sem rolagem lateral */}
          {!!result.videos?.length && (
            <Card><CardContent className="space-y-5 p-6">
              <p className="text-lg font-semibold">Vídeos gerados</p>
              {result.videos.map((v, i) => (
                <div key={`${v.id}-${v.createdAt}`} className="grid gap-5 border-t pt-5 first:border-t-0 first:pt-0 sm:grid-cols-2 xl:grid-cols-[240px_240px_minmax(0,1fr)]">
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">Original · {v.avatarName}</p>
                    {v.url ? <video src={v.url} controls playsInline className="aspect-[9/16] w-full rounded-2xl border bg-black object-contain" /> : <div className="flex aspect-[9/16] items-center justify-center rounded-2xl border text-xs text-muted-foreground">Sem arquivo</div>}
                    {v.url && <button className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => downloadVideo(v.url!, `${slug(result.title)}.mp4`)}><Download className="h-3 w-3" />baixar original</button>}
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-primary">Editado para Reels</p>
                    {v.editedUrl ? (
                      <>
                        <video key={v.editedUrl} src={v.editedUrl} controls playsInline className="aspect-[9/16] w-full rounded-2xl border-2 border-primary bg-black object-contain" />
                        <button className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => downloadVideo(v.editedUrl!, `${slug(result.title)}-reels.mp4`)}><Download className="h-3 w-3" />baixar editado</button>
                      </>
                    ) : (
                      <div className="flex aspect-[9/16] items-center justify-center rounded-2xl border-2 border-dashed p-4 text-center text-xs text-muted-foreground">Use o painel ao lado para editar com legendas, trilha e transições.</div>
                    )}
                  </div>
                  {v.url && t.threadId && (
                    <div className="sm:col-span-2 xl:col-span-1">
                      <ReelsEditPanel threadId={t.threadId} index={i} video={v} defaultHook={result.scenes[0]?.onScreen ?? ""} onDone={() => t.refetch()} />
                    </div>
                  )}
                </div>
              ))}
            </CardContent></Card>
          )}

          {/* 3. Apoio: legenda e ganchos */}
          <section className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <CaptionBlock caption={result.caption} hashtags={result.hashtags} altText={`Vídeo vertical: ${result.title}`} threadId={t.threadId} onSaved={() => t.refetch()} />
            <Card><CardContent className="space-y-2 p-6">
              <p className="font-semibold">Ganchos</p>
              {result.hooks.map((h, i) => (
                <div key={i} className="rounded-xl bg-muted/40 p-3 text-sm">
                  <p><Badge variant="outline" className="mr-2">{h.score}/10</Badge><b>{h.text}</b></p>
                  <p className="mt-1 text-xs text-muted-foreground">{h.why}</p>
                </div>
              ))}
            </CardContent></Card>
          </section>
        </>
      )}
    </Shell>
  );
}

/** Formulário da edição para Reels: gancho, chamada final e transição. */
function ReelsEditPanel({ threadId, index, video, defaultHook, onDone }: { threadId: number; index: number; video: NonNullable<VideoResult["videos"]>[number]; defaultHook: string; onDone: () => void }) {
  const [hook, setHook] = useState(video.edit?.hook ?? defaultHook);
  const [cta, setCta] = useState(video.edit?.cta ?? "");
  const [transition, setTransition] = useState(video.edit?.transition ?? true);
  const [dynamic, setDynamic] = useState(video.edit?.dynamic ?? true);
  const [musicId, setMusicId] = useState<string>(video.edit?.musicId ?? "");
  const [musicVolume, setMusicVolume] = useState(video.edit?.musicVolume ?? 0.35);
  const track = musicById(musicId);
  const edit = trpc.agents.editVideoForReels.useMutation({
    onSuccess: () => { toast.success("Vídeo editado para Reels."); onDone(); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="w-full space-y-3 rounded-2xl border p-4 text-sm">
      <p className="font-semibold">Editar para Reels</p>
      <p className="text-xs text-muted-foreground">Legenda palavra a palavra com destaque laranja, cortes com zoom, logo, barra de progresso e chamada final. Sempre 1080×1920.</p>
      <label className="block space-y-1"><span className="text-xs font-medium">Gancho (primeiros 2 s)</span>
        <input value={hook} maxLength={80} onChange={(e) => setHook(e.target.value)} className="h-8 w-full rounded-md border bg-background px-2 text-sm" />
      </label>
      <label className="block space-y-1"><span className="text-xs font-medium">Chamada final (opcional)</span>
        <input value={cta} maxLength={60} onChange={(e) => setCta(e.target.value)} className="h-8 w-full rounded-md border bg-background px-2 text-sm" />
      </label>
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={dynamic} onChange={(e) => setDynamic(e.target.checked)} /><span><b>Legendas dinâmicas:</b> gancho e palavras-chave gigantes atrás do avatar e ícones animados pelo assunto (fatura, desconto, obra, QR code…)</span></label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={transition} onChange={(e) => setTransition(e.target.checked)} />Transição de queima de filme com som</label>
      <label className="block space-y-1"><span className="text-xs font-medium">Trilha de fundo</span>
        <select value={musicId} onChange={(e) => setMusicId(e.target.value)} className="h-8 w-full rounded-md border bg-background px-1.5 text-xs">
          <option value="">Sem trilha (escolher no Instagram)</option>
          {(Object.keys(MUSIC_MOODS) as MusicMood[]).map((mood) => (
            <optgroup key={mood} label={MUSIC_MOODS[mood]}>
              {MUSIC_LIBRARY.filter((m) => m.mood === mood).map((m) => <option key={m.id} value={m.id}>{m.title} · {m.artist}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {track && (
        <div className="space-y-1.5">
          <audio key={track.id} src={track.url} controls preload="none" className="h-8 w-full" />
          <div className="flex items-center gap-1">
            {([["Baixo", 0.22], ["Médio", 0.35], ["Alto", 0.55]] as const).map(([label, v]) => (
              <button key={label} type="button" onClick={() => setMusicVolume(v)} className={cn("flex-1 rounded-md border px-1 py-0.5 text-xs", musicVolume === v ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground")}>{label}</button>
            ))}
          </div>
          <p className="text-[11px] leading-snug text-muted-foreground">A música abaixa sozinha quando ele fala. {MUSIC_LICENSE_NOTE}</p>
        </div>
      )}
      <Button size="sm" className="w-full gap-1.5" disabled={edit.isPending} onClick={() => edit.mutate({ threadId, videoIndex: index, hook, cta, transition, dynamic, musicId: musicId || null, musicVolume })}>
        {edit.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
        {edit.isPending ? (dynamic ? "Editando… (2 a 4 min)" : "Editando… (1 a 3 min)") : video.editedUrl ? "Editar de novo" : "Editar para Reels"}
      </Button>
    </div>
  );
}

/** Postar agora ou programar um quadro dos stories no Instagram. */
function StoryPostButtons({ threadId, index, state, onDone }: { threadId: number; index: number; state?: { status: string; scheduledAt: string | Date | null; publishedAt: string | Date | null }; onDone: () => void }) {
  const [picking, setPicking] = useState(false);
  const [when, setWhen] = useState("");
  const post = trpc.agents.publishStoryFrame.useMutation({
    onSuccess: (r) => { toast.success(r.status === "published" ? "Story publicado no Instagram!" : "Story programado! Ele aparece em Postagens."); setPicking(false); setWhen(""); onDone(); },
    onError: (e) => toast.error(e.message),
  });
  const fmt = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="space-y-1.5 pt-1">
      {state?.status === "published" && state.publishedAt && <p className="text-[11px] font-medium text-emerald-600">Publicado em {fmt(state.publishedAt)}</p>}
      {state?.status === "scheduled" && state.scheduledAt && <p className="text-[11px] font-medium text-blue-600">Programado para {fmt(state.scheduledAt)}</p>}
      {state?.status === "failed" && <p className="text-[11px] font-medium text-red-600">A última tentativa falhou</p>}
      {picking ? (
        <div className="space-y-1.5">
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-8 w-full rounded-md border bg-background px-2 text-xs" />
          <div className="flex gap-1.5">
            <Button size="sm" className="h-7 flex-1 text-xs" disabled={!when || post.isPending} onClick={() => post.mutate({ threadId, index, when: new Date(when).toISOString() })}>
              {post.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : "Confirmar"}
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setPicking(false)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-1.5">
          <Button size="sm" className="h-7 flex-1 gap-1 text-xs" disabled={post.isPending}
            onClick={() => {
              const again = state?.status === "published" && state.publishedAt
                ? `Este story JÁ FOI PUBLICADO em ${fmt(state.publishedAt)}.\n\nPublicar de novo vai criar um story repetido. Continuar?`
                : "Publicar este story agora no Instagram?";
              if (confirm(again)) post.mutate({ threadId, index, when: null });
            }}>
            {post.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}Postar
          </Button>
          <Button size="sm" variant="outline" className="h-7 flex-1 gap-1 text-xs" onClick={() => setPicking(true)}>
            <CalendarClock className="h-3 w-3" />Programar
          </Button>
        </div>
      )}
    </div>
  );
}

/** Agenda ou publica no Instagram um carrossel/post já criado. */
function PublishPanel({ threadId }: { threadId: number }) {
  const [when, setWhen] = useState("");
  const [collaborators, setCollaborators] = useState<string[]>([]);
  const [automation, setAutomation] = useState<CommentAutomationValue | null>(null);
  const checkAutomation = () => {
    if (commentAutomationReady(automation)) return true;
    toast.error("Preencha a palavra-chave, a resposta pública e a primeira mensagem da automação.");
    return false;
  };
  const existing = trpc.agents.outputPosts.useQuery({ threadId });
  const publish = trpc.agents.publishOutput.useMutation({
    onSuccess: (r) => { toast.success(r.status === "published" ? "Publicado no Instagram!" : "Agendado! Ele aparece no Calendário."); existing.refetch(); },
    onError: (e) => toast.error(e.message),
  });
  const fmt = (d: string | Date) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const last = existing.data?.[0];
  // Evita repetir o mesmo post sem querer (aconteceu em 25/11: o mesmo carrossel saiu 3 vezes).
  const okToRepeat = () => !last || confirm(last.status === "published" && last.publishedAt
    ? `Este conteúdo JÁ FOI PUBLICADO em ${fmt(last.publishedAt)}.\n\nPublicar de novo vai criar um post repetido no feed. Continuar?`
    : `Este conteúdo já está AGENDADO${last.scheduledAt ? ` para ${fmt(last.scheduledAt)}` : ""}.\n\nCriar outro agendamento vai repetir o post. Continuar?`);
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <p className="text-sm font-semibold">Publicar no Instagram</p>
      {last?.status === "published" && last.publishedAt && <p className="text-xs font-medium text-emerald-600">Já publicado em {fmt(last.publishedAt)}</p>}
      {last?.status === "scheduled" && last.scheduledAt && <p className="text-xs font-medium text-blue-600">Agendado para {fmt(last.scheduledAt)}</p>}
      <CollaboratorsInput value={collaborators} onChange={setCollaborators} />
      <CommentAutomationFields value={automation} onChange={setAutomation} />
      <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)}
        className="h-9 w-full rounded-md border bg-background px-2 text-sm" />
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className="flex-1" disabled={!when || publish.isPending}
          onClick={() => checkAutomation() && okToRepeat() && publish.mutate({ threadId, when: new Date(when).toISOString(), collaborators, commentAutomation: automation ?? undefined })}>Agendar</Button>
        <Button size="sm" className="flex-1" disabled={publish.isPending}
          onClick={() => { if (last ? okToRepeat() : confirm("Publicar agora no Instagram?")) checkAutomation() && publish.mutate({ threadId, when: null, collaborators, commentAutomation: automation ?? undefined }); }}>
          {publish.isPending ? "Enviando…" : "Postar agora"}
        </Button>
      </div>
    </div>
  );
}
