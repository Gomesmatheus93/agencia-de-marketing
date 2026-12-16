import { trpc } from "@/lib/trpc";
import { useId } from "react";
import { cn } from "@/lib/utils";
import { Link, useLocation } from "wouter";
import { TOOL_LABELS } from "@/lib/agentLabels";
import { OfficeMap, type OfficeAgent } from "@/components/agents/OfficeMap";

type State = "idle" | "thinking" | "tool" | "waiting_approval" | "failed";

// Cores dos robôs: laranjas e roxos da Alle, com variações para cada mesa ficar distinta.
const BOT_COLORS = ["#ff7300", "#7c00ae", "#ff9a3c", "#a23fd6", "#e8590c", "#c084fc", "#f59e0b", "#9333ea"];

const LAMP: Record<State, string> = { idle: "#9ca3af", thinking: "#a78bfa", tool: "#34d399", waiting_approval: "#fb923c", failed: "#ef4444" };
const SCREEN: Record<State, string> = { idle: "#1e1b3a", thinking: "#24184a", tool: "#0f1f2e", waiting_approval: "#3a1f0c", failed: "#3b0d0d" };

/** Escurece uma cor #rrggbb (sombras e detalhes do robô). */
function shade(hex: string, amount = 0.22) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.round(v * (1 - amount)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

function Eyes({ state }: { state: State }) {
  const eye = "#9ef0ff";
  if (state === "idle") return <g fill={eye}><rect x="95" y="41" width="10" height="2.5" rx="1.2" /><rect x="115" y="41" width="10" height="2.5" rx="1.2" /></g>;
  if (state === "waiting_approval") return <g stroke={eye} strokeWidth="3" fill="none" strokeLinecap="round"><path d="M95 43 q5 -7 10 0" /><path d="M115 43 q5 -7 10 0" /></g>;
  if (state === "failed") return <g stroke="#fca5a5" strokeWidth="2.6" strokeLinecap="round"><path d="M96 35 l8 8 M104 35 l-8 8" /><path d="M116 35 l8 8 M124 35 l-8 8" /></g>;
  // Trabalhando olha para o monitor (à esquerda); pensando olha para cima.
  const dx = state === "tool" ? -3 : 0;
  const dy = state === "thinking" ? -3 : 0;
  return (
    <g fill={eye} className="office-blink-eyes">
      <rect x={96 + dx} y={35 + dy} width="8" height="10" rx="3.5" />
      <rect x={116 + dx} y={35 + dy} width="8" height="10" rx="3.5" />
    </g>
  );
}

function Mouth({ state }: { state: State }) {
  if (state === "waiting_approval") return <path d="M104 49 q6 5 12 0" stroke="#9ef0ff" strokeWidth="2.4" fill="none" strokeLinecap="round" />;
  if (state === "failed") return <path d="M104 51 q6 -4 12 0" stroke="#fca5a5" strokeWidth="2.4" fill="none" strokeLinecap="round" />;
  if (state === "thinking") return <circle cx="110" cy="50" r="2" fill="#9ef0ff" />;
  return <rect x="105" y="49" width="10" height="2.4" rx="1.2" fill="#9ef0ff" opacity={state === "idle" ? 0.6 : 1} />;
}

function Screen({ state, clipId }: { state: State; clipId: string }) {
  return (
    <g>
      <rect x="24" y="56" width="54" height="36" rx="2" fill={SCREEN[state]} />
      <clipPath id={clipId}><rect x="24" y="56" width="54" height="36" rx="2" /></clipPath>
      <g clipPath={`url(#${clipId})`}>
        {state === "tool" && (
          <g className="office-code">
            {Array.from({ length: 14 }).map((_, i) => (
              <rect key={i} x={28 + (i % 3) * 4} y={59 + i * 4} width={10 + ((i * 7) % 22)} height="2" rx="1" fill={i % 4 === 0 ? "#ff9a3c" : i % 3 === 0 ? "#c4b5fd" : "#6ee7b7"} />
            ))}
          </g>
        )}
        {state === "thinking" && (
          <g>
            {[0, 1, 2].map((i) => <circle key={i} className="office-dot" style={{ animationDelay: `${i * 0.22}s` }} cx={41 + i * 10} cy="74" r="3" fill="#c4b5fd" />)}
          </g>
        )}
        {state === "idle" && <path d="M54 62 l-9 13 h6 l-3 11 l11 -15 h-6 l4 -9 z" fill="#ff7300" opacity="0.45" />}
        {state === "waiting_approval" && (
          <g>
            <circle cx="51" cy="74" r="11" fill="#fb923c" className="office-pulse" />
            <path d="M45.5 74 l4 4 l7.5 -8" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}
        {state === "failed" && (
          <g>
            <path d="M51 63 l11 20 h-22 z" fill="#ef4444" />
            <rect x="49.8" y="69" width="2.4" height="8" rx="1" fill="#fff" />
            <circle cx="51" cy="80" r="1.3" fill="#fff" />
          </g>
        )}
      </g>
      {/* reflexo do vidro */}
      <path d="M24 56 h20 l-14 36 h-6 z" fill="#fff" opacity="0.04" />
    </g>
  );
}

/** Objetos da mesa: cada agente tem uma combinação diferente. */
function Props({ variant, state }: { variant: number; state: State }) {
  const mug = (x: number) => (
    <g key="mug">
      {state === "idle" && (
        <g stroke="#cbd5e1" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity="0.8">
          <path className="office-steam" d={`M${x + 4} 88 q-3 -4 0 -8 q3 -4 0 -8`} />
          <path className="office-steam office-steam-b" d={`M${x + 9} 88 q-3 -4 0 -8 q3 -4 0 -8`} />
        </g>
      )}
      <rect x={x} y="92" width="13" height="16" rx="2.5" fill="#fff" />
      <rect x={x} y="96" width="13" height="4" fill="#ff7300" opacity="0.85" />
      <path d={`M${x + 13} 96 h3 a3.5 3.5 0 0 1 0 7 h-3`} stroke="#fff" strokeWidth="2.2" fill="none" />
    </g>
  );
  const plant = (x: number) => (
    <g key="plant">
      <ellipse cx={x + 4} cy="80" rx="5" ry="11" fill="#22c55e" transform={`rotate(-28 ${x + 4} 80)`} />
      <ellipse cx={x + 14} cy="78" rx="5" ry="12" fill="#16a34a" transform={`rotate(24 ${x + 14} 78)`} />
      <ellipse cx={x + 9} cy="74" rx="4.5" ry="12" fill="#4ade80" />
      <path d={`M${x} 90 h18 l-2.5 18 h-13 z`} fill="#c2410c" />
      <rect x={x - 1} y="88" width="20" height="4" rx="1.5" fill="#ea580c" />
    </g>
  );
  const books = (x: number) => (
    <g key="books">
      <rect x={x} y="101" width="26" height="7" rx="1.5" fill="#7c00ae" />
      <rect x={x + 2} y="95" width="23" height="6" rx="1.5" fill="#ff9a3c" />
      <rect x={x - 1} y="89.5" width="24" height="5.5" rx="1.5" fill="#38bdf8" />
      <rect x={x + 3} y="103" width="18" height="1.4" fill="#fff" opacity="0.5" />
    </g>
  );
  const lamp = (x: number) => (
    <g key="lamp">
      <path d={`M${x + 18} 78 l14 30 h-24 z`} fill="#fde68a" opacity={state === "idle" ? 0.12 : 0.28} />
      <rect x={x + 2} y="105" width="18" height="3.5" rx="1.5" fill="#374151" />
      <path d={`M${x + 10} 105 l-4 -22 l14 -8`} stroke="#374151" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d={`M${x + 14} 71 l12 -4 l4 12 z`} fill="#7c00ae" />
    </g>
  );
  const frame = (x: number) => (
    <g key="frame">
      <rect x={x} y="88" width="18" height="20" rx="2" fill="#fff" stroke="#e5e7eb" />
      <rect x={x + 2.5} y="90.5" width="13" height="15" rx="1" fill="#fed7aa" />
      <circle cx={x + 9} cy="95.5" r="2.6" fill="#ff7300" />
      <path d={`M${x + 2.5} 105.5 l4.5 -5 l3 3 l2 -2 l3.5 4 z`} fill="#7c00ae" opacity="0.7" />
    </g>
  );
  const sets = [
    [mug(150), plant(180)],
    [books(146), lamp(178)],
    [mug(150), frame(176)],
    [plant(150), books(174)],
    [frame(150), mug(176)],
    [lamp(144), plant(184)],
  ];
  return <g>{sets[variant % sets.length]}</g>;
}

/** Mesa com o robô do agente. viewBox com folga em cima para o balão de pensamento. */
export function Workstation({ state, color, variant = 0 }: { state: State; color: string; variant?: number }) {
  const clipId = useId();
  const working = state === "tool" || state === "thinking";
  const dark = shade(color);
  const arm = shade(color, 0.1);
  return (
    <svg viewBox="0 -26 220 206" className="w-full" aria-hidden>
      {/* sombra no chão */}
      <ellipse cx="110" cy="172" rx="98" ry="7" fill="#000" opacity="0.13" />

      {/* cadeira */}
      <rect x="76" y="56" width="68" height="64" rx="16" fill="#2e2440" />
      <rect x="82" y="60" width="56" height="8" rx="4" fill={color} opacity="0.55" />

      {/* robô */}
      <g className={cn(working && "office-bob", state === "idle" && "office-breathe", state === "failed" && "office-slump")}>
        <line x1="110" y1="22" x2="110" y2="10" stroke="#4b5563" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="110" cy="8" r="4.5" fill={LAMP[state]} className={cn(state !== "idle" && "office-lamp")} />
        <rect x="80" y="34" width="6" height="14" rx="2.5" fill={dark} />
        <rect x="134" y="34" width="6" height="14" rx="2.5" fill={dark} />
        <rect x="84" y="21" width="52" height="42" rx="13" fill={color} />
        <rect x="84" y="21" width="52" height="10" rx="5" fill="#fff" opacity="0.14" />
        <rect x="90" y="28" width="40" height="28" rx="8" fill="#1d1530" />
        <Eyes state={state} />
        <Mouth state={state} />
        <rect x="104" y="62" width="12" height="6" fill="#4b5563" />
        <rect x="86" y="66" width="48" height="44" rx="13" fill={color} />
        <rect x="86" y="96" width="48" height="14" rx="6" fill={dark} opacity="0.5" />
        <circle cx="110" cy="82" r="6" fill="#fff" opacity="0.9" />
        <path d="M111.5 77.5 l-3.5 5 h2.5 l-1.5 4.5 l4.5 -6 h-2.5 z" fill={color} />
        {/* braço esquerdo: sempre no teclado */}
        <path d="M91 76 Q82 96 98 104" stroke={arm} strokeWidth="9" fill="none" strokeLinecap="round" />
        {/* braço direito: acena quando terminou */}
        {state === "waiting_approval" ? (
          <g>
            <animateTransform attributeName="transform" type="rotate" values="-14 130 76;14 130 76;-14 130 76" dur="0.9s" repeatCount="indefinite" />
            <path d="M129 76 Q148 66 150 46" stroke={arm} strokeWidth="9" fill="none" strokeLinecap="round" />
            <circle cx="150" cy="42" r="6.5" fill={color} />
          </g>
        ) : (
          <path d="M129 76 Q138 96 122 104" stroke={arm} strokeWidth="9" fill="none" strokeLinecap="round" />
        )}
      </g>

      {/* monitor */}
      <rect x="47" y="94" width="8" height="12" fill="#4b5563" />
      <rect x="36" y="105" width="30" height="4" rx="2" fill="#374151" />
      <rect x="19" y="51" width="64" height="46" rx="5" fill="#2a2440" />
      <Screen state={state} clipId={clipId} />
      <circle cx="51" cy="94.5" r="1" fill="#6b7280" />

      {/* mesa */}
      <rect x="10" y="108" width="200" height="10" rx="3" fill="#ecc89c" />
      <rect x="10" y="108" width="200" height="3" rx="1.5" fill="#fff" opacity="0.35" />
      <rect x="20" y="118" width="180" height="50" rx="4" fill="#c9935f" />
      <rect x="20" y="118" width="180" height="5" fill="#000" opacity="0.08" />
      <rect x="150" y="128" width="40" height="30" rx="3" fill="#b98352" />
      <rect x="164" y="141" width="12" height="3" rx="1.5" fill="#ecc89c" />
      <rect x="30" y="128" width="110" height="3" rx="1.5" fill={color} opacity="0.5" />

      {/* teclado e mãos */}
      <rect x="88" y="103" width="46" height="6" rx="2" fill="#4b5563" />
      <rect x="90" y="104" width="42" height="1.4" fill="#9ca3af" opacity="0.6" />
      <circle cx="98" cy="103" r="5" fill={color} className={cn(state === "tool" && "office-type")} />
      {state !== "waiting_approval" && <circle cx="122" cy="103" r="5" fill={color} className={cn(state === "tool" && "office-type office-type-b")} />}

      <Props variant={variant} state={state} />

      {/* balões */}
      {state === "thinking" && (
        <g className="office-float">
          <circle cx="140" cy="16" r="3" fill="#fff" />
          <circle cx="149" cy="6" r="4.5" fill="#fff" />
          <ellipse cx="176" cy="-10" rx="28" ry="14" fill="#fff" />
          {[0, 1, 2].map((i) => <circle key={i} className="office-dot" style={{ animationDelay: `${i * 0.22}s` }} cx={166 + i * 10} cy="-10" r="3" fill="#7c00ae" />)}
        </g>
      )}
      {state === "idle" && (
        <g fill="#7c00ae" fontFamily="ui-monospace, monospace" fontWeight="700">
          <text x="140" y="14" fontSize="11" className="office-z">z</text>
          <text x="148" y="6" fontSize="8" className="office-z office-z-b">z</text>
        </g>
      )}
      {state === "failed" && <path d="M142 30 q4 6 0 9 q-4 -3 0 -9 z" fill="#7dd3fc" className="office-sweat" />}
      {state === "waiting_approval" && (
        <g className="office-float">
          <circle cx="176" cy="20" r="11" fill="#fb923c" />
          <rect x="174.6" y="13" width="2.8" height="9" rx="1.2" fill="#fff" />
          <circle cx="176" cy="25.5" r="1.6" fill="#fff" />
        </g>
      )}
    </svg>
  );
}

function timeAgo(date: Date | string | null) {
  if (!date) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} d`;
}

export default function AgentOffice() {
  const [, navigate] = useLocation();
  const list = trpc.agents.list.useQuery(undefined, { retry: false });
  const office = trpc.agents.office.useQuery(undefined, { refetchInterval: 2000, retry: false });

  if (list.error?.data?.code === "UNAUTHORIZED" || office.error?.data?.code === "UNAUTHORIZED") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#a3d98a] text-[#2e2440]">
        <p className="rounded-xl bg-white px-5 py-3 shadow">Faça <Link href="/login" className="font-semibold text-[#7c00ae] underline">login</Link> para ver o escritório.</p>
      </div>
    );
  }

  const activity = new Map((office.data ?? []).map((a) => [a.agentSlug, a]));
  const counts = { working: 0, waiting: 0, failed: 0 };
  for (const a of office.data ?? []) {
    if (a.state === "tool" || a.state === "thinking") counts.working++;
    if (a.state === "waiting_approval") counts.waiting++;
    if (a.state === "failed") counts.failed++;
  }
  const agents: OfficeAgent[] = (list.data?.agents ?? []).map((agent, i) => {
    const a = activity.get(agent.slug);
    const state: State = a?.state ?? "idle";
    const bubble =
      state === "tool" ? `${TOOL_LABELS[a!.tool!.name] ?? a!.tool!.name}${a!.tool!.detail ? ` · ${a!.tool!.detail}` : ""}…`
      : state === "thinking" ? "Pensando…"
      : state === "waiting_approval" ? "Terminei! Aprove para eu seguir"
      : state === "failed" ? `Parei: ${(a?.error ?? "erro").slice(0, 60)}`
      : null;
    const short = agent.name.replace(/^Agente (de |)/, "");
    const doing = a?.threadTitle ? `Tarefa: ${a.threadTitle}${a.updatedAt ? ` (${timeAgo(a.updatedAt)})` : ""}` : agent.role;
    return { slug: agent.slug, name: short, state, bubble, color: BOT_COLORS[i % BOT_COLORS.length], title: `${agent.name}\n${doing}\nClique para abrir` };
  });

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#a3d98a] text-[#2e2440]">
      <style>{OFFICE_CSS}</style>
      <header className="z-10 flex flex-wrap items-center justify-between gap-2 border-b border-black/10 bg-white/90 px-4 py-2 shadow-sm backdrop-blur">
        <div className="flex items-center gap-2.5">
          <img src="/logo.png" alt="" className="h-8 w-8" />
          <div>
            <h1 className="text-base font-extrabold leading-tight">Escritório da Alle</h1>
            <p className="text-[11px] text-slate-500">Ao vivo · quem está livre passeia; quando chega trabalho, vai para a mesa</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800">● {counts.working} trabalhando</span>
          <span className="rounded-full bg-orange-100 px-2.5 py-1 text-orange-800">● {counts.waiting} aguardando você</span>
          {counts.failed > 0 && <span className="rounded-full bg-red-100 px-2.5 py-1 text-red-800">● {counts.failed} com erro</span>}
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">● {agents.length - counts.working - counts.waiting - counts.failed} livres</span>
          <Link href="/dashboard/agents" className="ml-1 rounded-full bg-[#2e2440] px-3 py-1 text-white hover:bg-[#3f3557]">Abrir plataforma</Link>
        </div>
      </header>
      <main className="min-h-0 flex-1">
        <OfficeMap agents={agents} ready={Boolean(list.data && office.data)} onOpen={(slug) => navigate(`/dashboard/agents/${slug}`)} />
      </main>
    </div>
  );
}

export const OFFICE_CSS = `
@keyframes office-scroll { from { transform: translateY(0) } to { transform: translateY(-24px) } }
.office-code { animation: office-scroll 1.6s linear infinite; }
@keyframes office-blink { 0%,100% { opacity: .25 } 50% { opacity: 1 } }
.office-dot { animation: office-blink 1s ease-in-out infinite; }
.office-lamp { animation: office-blink 1.2s ease-in-out infinite; }
.office-twinkle { animation: office-blink 2.4s ease-in-out infinite; }
@keyframes office-pulse { 0%,100% { opacity: .85 } 50% { opacity: 1 } }
.office-pulse { animation: office-pulse 1.2s ease-in-out infinite; }
@keyframes office-bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-1.5px) } }
.office-bob { animation: office-bob .6s ease-in-out infinite; }
@keyframes office-breathe { 0%,100% { transform: translateY(0) } 50% { transform: translateY(1.5px) } }
.office-breathe { animation: office-breathe 3.2s ease-in-out infinite; }
.office-slump { transform: translateY(3px); }
@keyframes office-type { 0%,100% { transform: translateY(0) } 50% { transform: translateY(2px) } }
.office-type { animation: office-type .22s ease-in-out infinite; }
.office-type-b { animation-delay: .11s; }
@keyframes office-eyes { 0%,92%,100% { transform: scaleY(1) } 96% { transform: scaleY(.1) } }
.office-blink-eyes { transform-box: fill-box; transform-origin: center; animation: office-eyes 4s infinite; }
@keyframes office-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
.office-float { animation: office-float 2s ease-in-out infinite; }
@keyframes office-z { 0% { opacity: 0; transform: translate(0,4px) } 30% { opacity: 1 } 100% { opacity: 0; transform: translate(8px,-10px) } }
.office-z { animation: office-z 2.6s ease-out infinite; }
.office-z-b { animation-delay: 1.3s; }
@keyframes office-steam { 0% { opacity: 0; transform: translateY(4px) } 40% { opacity: .9 } 100% { opacity: 0; transform: translateY(-6px) } }
.office-steam { animation: office-steam 2.2s ease-out infinite; }
.office-steam-b { animation-delay: 1.1s; }
@keyframes office-sweat { 0% { opacity: 0; transform: translateY(0) } 30% { opacity: 1 } 100% { opacity: 0; transform: translateY(10px) } }
.office-sweat { animation: office-sweat 1.8s ease-in infinite; }
@keyframes office-walk { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-2.5px) } }
.office-walk-a { animation: office-walk .32s ease-in-out infinite; }
.office-walk-b { animation: office-walk .32s ease-in-out infinite; animation-delay: .16s; }
.office-agent:hover { filter: brightness(1.08) drop-shadow(0 0 6px rgba(255,255,255,.9)); }
@media (prefers-reduced-motion: reduce) {
  .office-code, .office-dot, .office-lamp, .office-twinkle, .office-pulse, .office-bob, .office-breathe, .office-type,
  .office-blink-eyes, .office-float, .office-z, .office-steam, .office-sweat, .office-walk-a, .office-walk-b { animation: none; }
}
`;
