/**
 * Cache curto, em memória, das leituras pesadas do banco (painel do mês, artes do planejamento,
 * tela inicial, uso dos CTAs). Criado em 16/12/2026 para reduzir o egress do Supabase, que
 * estourou a cota do plano gratuito: a mesma tela aberta várias vezes passa a ler o banco uma vez.
 *
 * Nunca mostra dado velho por muito tempo:
 * - toda mutation do tRPC que dá certo limpa o cache inteiro (server/_core/trpc.ts, auditChanges);
 * - criar, mudar o status ou o resultado de uma tarefa de agente também limpa (server/agents/store.ts);
 * - o resto (agendadores, webhooks) expira sozinho em TTL_MS.
 * O sistema roda num servidor só, então memória local basta (sem Redis).
 */

const TTL_MS = 90_000;
const MAX_ENTRIES = 500;

type Entry = { value: unknown; expires: number };
const store = new Map<string, Entry>();
// Pedidos iguais ao mesmo tempo (várias abas) esperam a mesma leitura em vez de ir ao banco cada um.
const inflight = new Map<string, Promise<unknown>>();
let generation = 0;

export async function cached<T>(key: string, load: () => Promise<T>, ttlMs = TTL_MS): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;

  const startedAt = generation;
  const promise = load()
    .then((value) => {
      // Se o cache foi limpo durante a leitura, o valor pode já estar velho: devolve, mas não guarda.
      if (startedAt === generation) {
        if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value!);
        store.set(key, { value, expires: Date.now() + ttlMs });
      }
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

/** Limpa tudo: chamado depois de qualquer alteração. */
export function clearQueryCache() {
  generation++;
  store.clear();
  inflight.clear();
}
