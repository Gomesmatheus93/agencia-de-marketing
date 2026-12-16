import { and, eq, gte, lt, or } from "drizzle-orm";
import { z } from "zod";
import { dmAutoReplyLog, dmAutoReplySettings, motionVideos, socialPosts } from "../drizzle/schema";
import { protectedProcedure, router } from "./_core/trpc";
import * as store from "./agents/store";
import * as db from "./db";
import { cached } from "./_core/queryCache";

// Visão do período (semana ou mês) para o Dashboard: pautas dos planos (com a arte criada) e postagens.

type PlanItem = { date: string; time?: string; type?: string; title: string; format?: string; collab?: string | null };
type Output = { threadId: number; agentSlug: string; images: string[]; total: number; videoUrl: string | null };
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Meia-noite de Brasília (UTC-3) do dia informado. */
function brMidnight(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 3));
}

export const dashboardRouter = router({
  period: protectedProcedure
    .input(z.object({ start: day, end: day })) // end incluso
    // Cache curto (queryCache): o painel é aberto muitas vezes e lê todo o planejamento do mês.
    .query(({ ctx, input }) => cached(`dashboard.period:${ctx.user.id}:${ctx.actualUser.id}:${input.start}:${input.end}`, async () => {
      const inRange = (date?: string) => Boolean(date) && date! >= input.start && date! <= input.end;

      // Pautas: dos planos mais novos para os mais antigos; um dia já coberto por um plano mais novo
      // não pega pautas de um plano mais antigo (a semana pode cruzar dois planos/meses).
      const plans = await store.listThreads(ctx.user.id, "planejamento", "task");
      const covered = new Set<string>();
      const items: Array<PlanItem & { planThreadId: number; index: number; output: Output | null }> = [];
      for (const plan of plans) {
        const planItems = ((plan.result as { items?: PlanItem[] } | null)?.items ?? []);
        const fresh = planItems.map((it, index) => ({ it, index })).filter(({ it }) => inRange(it.date) && !covered.has(it.date));
        if (!fresh.length) continue;
        const outputs = new Map<number, Output>();
        for (const t of await store.listPlanOutputs(ctx.user.id, plan.id)) {
          const index = Number((t.taskInput as { planLink?: { index?: number } } | null)?.planLink?.index);
          const r = (t.result ?? {}) as Record<string, any>;
          const arts: string[] = (r.slides?.map((s: any) => s.imageUrl) ?? r.frames?.map((f: any) => f.imageUrl) ?? (r.imageUrl ? [r.imageUrl] : [])).filter(Boolean);
          const video = r.videos?.[0];
          if (!Number.isInteger(index) || (!arts.length && !video)) continue;
          outputs.set(index, { threadId: t.id, agentSlug: t.agentSlug, images: arts.slice(0, 1), total: arts.length, videoUrl: video ? (video.editedUrl ?? video.url ?? null) : null });
        }
        const dates = new Set<string>();
        for (const { it, index } of fresh) {
          dates.add(it.date);
          items.push({ date: it.date, time: it.time, type: it.type, title: it.title, format: it.format, collab: it.collab ?? null, planThreadId: plan.id, index, output: outputs.get(index) ?? null });
        }
        dates.forEach((d) => covered.add(d));
      }
      items.sort((a, b) => `${a.date} ${a.time ?? ""}`.localeCompare(`${b.date} ${b.time ?? ""}`));
      // Conta restrita (desde 11/12/2026): vê o planejamento inteiro da semana e do mês, como a equipe.
      // As artes fora de users.allowedThreads abrem só para ver (isPlanContent em _core/trpc.ts).
      const limited = ctx.actualUser.accountType === "limited";
      const allowed = new Set((ctx.actualUser as { allowedThreads?: number[] | null }).allowedThreads ?? []);
      const visible = items.map((it) => ({ ...it, output: it.output ? { ...it.output, canEdit: !limited || allowed.has(it.output.threadId) } : null }));

      // Vídeos motion ligados às pautas (o mais novo de cada pauta), prontos.
      const mconn = await db.getDb();
      const motions = mconn ? await mconn.select({ id: motionVideos.id, title: motionVideos.title, videoUrl: motionVideos.videoUrl, posterUrl: motionVideos.posterUrl, status: motionVideos.status, planLink: motionVideos.planLink, createdAt: motionVideos.createdAt })
        .from(motionVideos).where(eq(motionVideos.userId, ctx.user.id)) : [];
      const motionFor = (planThreadId: number, index: number) => motions
        .filter((m) => m.status === "pronto" && m.videoUrl && m.planLink?.threadId === planThreadId && m.planLink?.index === index)
        .sort((a, b) => +b.createdAt - +a.createdAt)[0] ?? null;
      const withMotion = visible.map((it) => {
        const m = motionFor(it.planThreadId, it.index);
        return { ...it, motion: m ? { id: m.id, title: m.title, videoUrl: m.videoUrl!, posterUrl: m.posterUrl } : null };
      });

      // Postagens do período (agendadas ou publicadas dentro dele).
      const start = brMidnight(input.start);
      const end = new Date(brMidnight(input.end).getTime() + 86_400_000);
      const conn = await db.getDb();
      const posts = conn ? await conn.select({ status: socialPosts.status, scheduledAt: socialPosts.scheduledAt, publishedAt: socialPosts.publishedAt, title: socialPosts.title, metadata: socialPosts.metadata, errorMessage: socialPosts.errorMessage, igMediaId: socialPosts.igMediaId })
        .from(socialPosts)
        .where(and(eq(socialPosts.userId, ctx.user.id), or(
          and(gte(socialPosts.scheduledAt, start), lt(socialPosts.scheduledAt, end)),
          and(gte(socialPosts.publishedAt, start), lt(socialPosts.publishedAt, end)),
        ))) : [];
      const now = Date.now();
      const next = posts.filter((p) => p.status === "scheduled" && p.scheduledAt && +p.scheduledAt > now)
        .sort((a, b) => +a.scheduledAt! - +b.scheduledAt!)[0];

      // Atendimento automático no período: respostas no Direct (todas as contas da empresa) e cliques no link curto (total).
      const ig = await db.getInstagramConnection(ctx.user.id);
      const dmReplies = conn && ig?.instagramAccountId
        ? (await conn.select({ id: dmAutoReplyLog.id }).from(dmAutoReplyLog)
            .where(and(eq(dmAutoReplyLog.igAccountId, ig.instagramAccountId), gte(dmAutoReplyLog.sentAt, start), lt(dmAutoReplyLog.sentAt, end)))).length
        : 0;
      const [dm] = conn ? await conn.select({ clicks: dmAutoReplySettings.linkClicks, slug: dmAutoReplySettings.shortSlug }).from(dmAutoReplySettings).where(eq(dmAutoReplySettings.userId, ctx.user.id)) : [];

      return {
        items: withMotion,
        dmReplies,
        shortLink: dm?.slug ? { slug: dm.slug, clicks: dm.clicks } : null,
        postList: (limited ? [] : posts)
          .map((p) => {
            let collaborators: string[] = [];
            try { collaborators = (JSON.parse(p.metadata ?? "{}") as { collaborators?: string[] }).collaborators ?? []; } catch { /* metadata antigo */ }
            return { title: p.title, status: p.status, scheduledAt: p.scheduledAt, publishedAt: p.publishedAt, igMediaId: p.igMediaId, errorMessage: p.errorMessage, collaborators };
          })
          .sort((a, b) => +(a.publishedAt ?? a.scheduledAt ?? 0) - +(b.publishedAt ?? b.scheduledAt ?? 0)),
        posts: {
          published: posts.filter((p) => p.status === "published").length,
          scheduled: posts.filter((p) => p.status === "scheduled").length,
          failed: posts.filter((p) => p.status === "failed").length,
          next: next ? { title: next.title, scheduledAt: next.scheduledAt } : null,
        },
      };
    })),
});
