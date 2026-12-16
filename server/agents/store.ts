import { and, asc, desc, eq, sql } from "drizzle-orm";
import { agentFiles, agentMessages, agentThreads, type AgentMessage, type AgentThread } from "../../drizzle/schema";
import { getDb } from "../db";
import { cached, clearQueryCache } from "../_core/queryCache";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

// ─── Threads ──────────────────────────────────────────────────────────────────

/**
 * `result` sem o código das artes (`svg`) nem as versões anteriores (`previous`), no topo e em cada
 * slide/quadro. Isso é ~90% do peso e nenhuma lista usa. Ler o resultado inteiro em toda lista
 * estourou a cota de tráfego (egress) do Supabase em 12/2026. A arte completa vem só em getThread.
 */
const stripArray = (name: "slides" | "frames") => {
  const key = sql.raw(`'${name}'`);
  return sql`case when jsonb_typeof(j->${key}) = 'array' then jsonb_build_object(${key}, (
  select coalesce(jsonb_agg(case when jsonb_typeof(e) = 'object' then e - 'svg' - 'previous' else e end order by i), '[]'::jsonb)
  from jsonb_array_elements(j->${key}) with ordinality as x(e, i))) else '{}'::jsonb end`;
};
export const lightResult = sql<Record<string, unknown> | null>`(select case when jsonb_typeof(j) = 'object'
  then (j - 'svg' - 'previous') || ${stripArray("slides")} || ${stripArray("frames")} else j end
  from (select ${agentThreads.result}::jsonb as j) as r)`.mapWith(agentThreads.result);

/** Colunas de agent_threads com o resultado leve, para listas. */
export const lightThreadColumns = {
  id: agentThreads.id, userId: agentThreads.userId, agentSlug: agentThreads.agentSlug, title: agentThreads.title,
  status: agentThreads.status, lastError: agentThreads.lastError, mode: agentThreads.mode, taskInput: agentThreads.taskInput,
  result: lightResult, createdAt: agentThreads.createdAt, updatedAt: agentThreads.updatedAt,
};

export async function createThread(
  userId: number,
  agentSlug: string,
  title: string,
  task?: { input: Record<string, unknown> }
): Promise<AgentThread> {
  const db = await requireDb();
  const [thread] = await db.insert(agentThreads).values({
    userId, agentSlug, title: title.slice(0, 255),
    ...(task ? { mode: "task" as const, taskInput: task.input } : {}),
  }).returning();
  clearQueryCache();
  return thread;
}

/** Tarefa feita para o planejamento das academias (não entra no planejamento/painel da Alle). */
export const isForUnits = (t: Pick<AgentThread, "taskInput">) => (t.taskInput as { forUnits?: boolean } | null)?.forUnits === true;

/**
 * scope "alle" (padrão) deixa de fora as tarefas das academias; "unidades" traz só elas; "todos" traz tudo.
 */
export async function listThreads(userId: number, agentSlug: string, mode: AgentThread["mode"] = "chat", scope: "alle" | "unidades" | "todos" = "alle"): Promise<AgentThread[]> {
  const db = await requireDb();
  // Cache curto (queryCache) e cópia: quem chama pode mexer no resultado sem estragar o cache.
  const rows: AgentThread[] = structuredClone(await cached(`listThreads:${userId}:${agentSlug}:${mode}`, () =>
    db.select(lightThreadColumns).from(agentThreads)
      .where(and(eq(agentThreads.userId, userId), eq(agentThreads.agentSlug, agentSlug), eq(agentThreads.mode, mode)))
      // Tarefas em ordem de criação: editar o resultado (texto, arte) não muda a posição.
      .orderBy(desc(mode === "task" ? agentThreads.createdAt : agentThreads.updatedAt))));
  if (scope === "todos") return rows;
  return rows.filter((t) => (scope === "unidades") === isForUnits(t));
}

/** Só a tarefa mais nova do agente (fora as das academias), com o resultado leve. */
export async function latestTask(userId: number, agentSlug: string): Promise<AgentThread | undefined> {
  const db = await requireDb();
  const [row] = structuredClone(await cached(`latestTask:${userId}:${agentSlug}`, () => db.select(lightThreadColumns).from(agentThreads)
    .where(and(eq(agentThreads.userId, userId), eq(agentThreads.agentSlug, agentSlug), eq(agentThreads.mode, "task"),
      sql`coalesce(${agentThreads.taskInput}->>'forUnits', 'false') <> 'true'`))
    .orderBy(desc(agentThreads.createdAt)).limit(1)));
  return row;
}

/** Conteúdos criados a partir das pautas de um planejamento (taskInput.planLink.threadId). */
export async function listPlanOutputs(userId: number, planThreadId: number): Promise<AgentThread[]> {
  const db = await requireDb();
  return structuredClone(await cached(`planOutputs:${userId}:${planThreadId}`, () => db.select(lightThreadColumns).from(agentThreads)
    .where(and(
      eq(agentThreads.userId, userId),
      eq(agentThreads.mode, "task"),
      sql`(${agentThreads.taskInput}->'planLink'->>'threadId')::int = ${planThreadId}`,
    ))
    .orderBy(asc(agentThreads.createdAt))));
}

export async function getThread(userId: number, threadId: number): Promise<AgentThread | undefined> {
  const db = await requireDb();
  const [thread] = await db.select().from(agentThreads)
    .where(and(eq(agentThreads.id, threadId), eq(agentThreads.userId, userId)))
    .limit(1);
  return thread;
}

export async function setThreadStatus(threadId: number, status: AgentThread["status"], lastError: string | null = null) {
  const db = await requireDb();
  await db.update(agentThreads).set({ status, lastError }).where(eq(agentThreads.id, threadId));
  clearQueryCache();
}

export async function setThreadResult(threadId: number, result: Record<string, unknown>) {
  const db = await requireDb();
  await db.update(agentThreads).set({ result }).where(eq(agentThreads.id, threadId));
  clearQueryCache();
}

export async function deleteThread(userId: number, threadId: number) {
  const db = await requireDb();
  const thread = await getThread(userId, threadId);
  if (!thread) return;
  await db.delete(agentMessages).where(eq(agentMessages.threadId, threadId));
  await db.delete(agentThreads).where(eq(agentThreads.id, threadId));
  clearQueryCache();
}

/** Resultado da rodada mais recente (concluída) de uma tarefa de tela. */
export async function latestTaskResult(userId: number, agentSlug: string): Promise<{ result: Record<string, unknown>; date: string } | null> {
  const threads = await listThreads(userId, agentSlug, "task");
  const done = threads.find((t) => t.result && t.status !== "running");
  return done ? { result: done.result!, date: done.updatedAt.toLocaleDateString("pt-BR") } : null;
}

/** Turnos interrompidos por um restart do servidor nunca terminam sozinhos. */
export async function failStaleRuns() {
  const db = await requireDb();
  await db.update(agentThreads)
    .set({ status: "failed", lastError: "Execução interrompida (o servidor reiniciou). Envie a mensagem de novo." })
    .where(eq(agentThreads.status, "running"));
}

// ─── Mensagens ────────────────────────────────────────────────────────────────

export async function addMessage(
  threadId: number,
  role: AgentMessage["role"],
  content: unknown[],
  extra: { approval?: AgentMessage["approval"]; usage?: Record<string, unknown> } = {}
): Promise<AgentMessage> {
  const db = await requireDb();
  const [message] = await db.insert(agentMessages)
    .values({ threadId, role, content, approval: extra.approval ?? null, usage: extra.usage ?? null })
    .returning();
  await db.update(agentThreads).set({ updatedAt: new Date() }).where(eq(agentThreads.id, threadId));
  return message;
}

export async function listMessages(threadId: number): Promise<AgentMessage[]> {
  const db = await requireDb();
  return db.select().from(agentMessages).where(eq(agentMessages.threadId, threadId)).orderBy(asc(agentMessages.id));
}

export async function setApproval(userId: number, messageId: number, approval: "approved" | "rejected" | "pending") {
  const db = await requireDb();
  const [message] = await db.select().from(agentMessages).where(eq(agentMessages.id, messageId)).limit(1);
  if (!message || !(await getThread(userId, message.threadId))) throw new Error("Mensagem não encontrada");
  await db.update(agentMessages).set({ approval }).where(eq(agentMessages.id, messageId));
}

// ─── Memória (arquivos) ───────────────────────────────────────────────────────

export async function listFiles(userId: number) {
  const db = await requireDb();
  return db.select({ path: agentFiles.path, updatedAt: agentFiles.updatedAt, size: agentFiles.content })
    .from(agentFiles).where(eq(agentFiles.userId, userId)).orderBy(asc(agentFiles.path))
    .then((rows) => rows.map((r) => ({ path: r.path, updatedAt: r.updatedAt, size: r.size.length })));
}

export async function readFile(userId: number, path: string): Promise<string | null> {
  const db = await requireDb();
  const [row] = await db.select().from(agentFiles)
    .where(and(eq(agentFiles.userId, userId), eq(agentFiles.path, path))).limit(1);
  return row?.content ?? null;
}

export async function writeFile(userId: number, path: string, content: string) {
  const db = await requireDb();
  await db.insert(agentFiles).values({ userId, path, content })
    .onConflictDoUpdate({ target: [agentFiles.userId, agentFiles.path], set: { content, updatedAt: new Date() } });
}

export async function deleteFile(userId: number, path: string) {
  const db = await requireDb();
  await db.delete(agentFiles).where(and(eq(agentFiles.userId, userId), eq(agentFiles.path, path)));
}

// ─── Escritório (visão ao vivo de todos os agentes) ───────────────────────────

export type AgentActivity = {
  agentSlug: string;
  threadId: number | null;
  threadTitle: string | null;
  state: "idle" | "thinking" | "tool" | "waiting_approval" | "failed";
  tool: { name: string; detail: string } | null;
  error: string | null;
  updatedAt: Date | null;
};

type Block = { type: string; name?: string; input?: Record<string, unknown> };

function toolDetail(b: Block): string {
  const i = b.input ?? {};
  return String(i.script ?? i.path ?? i.name ?? (i.limit ? `${i.limit} posts` : ""));
}

/** O que o agente está fazendo agora nesta conversa. */
export async function activityOf(thread: AgentThread): Promise<AgentActivity> {
  const db = await requireDb();
  const base = { agentSlug: thread.agentSlug, threadId: thread.id, threadTitle: thread.title, tool: null, error: null, updatedAt: thread.updatedAt };
  if (thread.status === "failed") return { ...base, state: "failed", error: thread.lastError };
  if (thread.status === "running") {
    const [last] = await db.select().from(agentMessages)
      .where(eq(agentMessages.threadId, thread.id)).orderBy(desc(agentMessages.id)).limit(1);
    // Último bloco do assistente com pedido de ferramenta e ainda sem resultado = executando.
    const tools = last?.role === "assistant" ? (last.content as Block[]).filter((b) => b.type === "tool_use") : [];
    if (tools.length) {
      const t = tools[tools.length - 1];
      return { ...base, state: "tool", tool: { name: t.name ?? "", detail: toolDetail(t) } };
    }
    return { ...base, state: "thinking" };
  }
  const [pending] = await db.select({ id: agentMessages.id }).from(agentMessages)
    .where(and(eq(agentMessages.threadId, thread.id), eq(agentMessages.approval, "pending"))).limit(1);
  return { ...base, state: pending ? "waiting_approval" : "idle" };
}

/** O que cada agente está fazendo agora, a partir da conversa mais recente dele. */
export async function officeSnapshot(userId: number, agentSlugs: string[]): Promise<AgentActivity[]> {
  const db = await requireDb();
  return Promise.all(agentSlugs.map(async (agentSlug): Promise<AgentActivity> => {
    // Consultado a cada 2 s pelo Escritório: sem o resultado, que ele não usa.
    const [thread] = await db.select({ ...lightThreadColumns, result: sql<null>`null` }).from(agentThreads)
      .where(and(eq(agentThreads.userId, userId), eq(agentThreads.agentSlug, agentSlug)))
      .orderBy(desc(agentThreads.updatedAt)).limit(1);
    if (!thread) return { agentSlug, threadId: null, threadTitle: null, state: "idle", tool: null, error: null, updatedAt: null };
    return activityOf(thread);
  }));
}
