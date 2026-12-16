import { memo, useEffect, useRef, useState } from "react";

/**
 * Escritório visto de cima. Agente livre passeia pelas áreas comuns (copa, lounge, pingue-pongue…);
 * quando recebe trabalho, caminha pelos corredores até a mesa dele e trabalha no computador.
 */

export type OfficeState = "idle" | "thinking" | "tool" | "waiting_approval" | "failed";
export type OfficeAgent = { slug: string; name: string; state: OfficeState; bubble: string | null; title: string; color: string };

type P = { x: number; y: number };
type Spot = { id: string; pos: P; via: P[]; facing: "up" | "down"; sit?: boolean };

export const LAMP: Record<OfficeState, string> = { idle: "#9ca3af", thinking: "#a78bfa", tool: "#34d399", waiting_approval: "#fb923c", failed: "#ef4444" };
const SCREEN: Record<OfficeState, string> = { idle: "#2e2440", thinking: "#6d28d9", tool: "#059669", waiting_approval: "#ea580c", failed: "#dc2626" };

// Corredores: linhas verticais (x) e horizontais (y) por onde os agentes andam.
const XS = [395, 870, 1325];
const YS = [80, 385, 690];
const nearest = (arr: number[], v: number) => arr.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const PODS = [
  { name: "Estratégia", x: 430, y: 100, fill: "#f3e8ff", edge: "#d8b4fe", ink: "#7c00ae", slugs: ["marca", "auditoria", "planejamento", "pesquisa-viral"] },
  { name: "Criação", x: 890, y: 100, fill: "#ffedd5", edge: "#fdba74", ink: "#c2410c", slugs: ["legendas", "carrossel", "stories", "ctas"] },
  { name: "Vídeo e perfil", x: 430, y: 400, fill: "#e0f2fe", edge: "#7dd3fc", ink: "#0369a1", slugs: ["reels", "video-ia", "reaproveitamento", "perfil"] },
  { name: "Atendimento", x: 890, y: 400, fill: "#dcfce7", edge: "#86efac", ink: "#15803d", slugs: ["respostas", "comentarios", "direct", "humanizador"] },
];

type Desk = { x: number; y: number; seat: Spot };
const DESKS: Desk[] = PODS.flatMap((pod, p) => [0, 1, 2, 3].map((k) => {
  const c = k % 2, r = Math.floor(k / 2);
  const x = pod.x + 35 + c * 200, y = pod.y + 40 + r * 125;
  const pos = { x: x + 75, y: y + 112 };
  const via = r === 1 ? [{ x: pos.x, y: pod.y + 290 }] : [{ x: nearest(XS, pos.x), y: pos.y }];
  return { x, y, seat: { id: `desk-${p}-${k}`, pos, via, facing: "up" as const, sit: true } };
}));

const door = (y: number, extra: P[] = []) => [{ x: 330, y }, { x: 380, y }, { x: 395, y }, ...extra];
const IDLE_SPOTS: Spot[] = [
  // sala de reunião
  { id: "reuniao-1", pos: { x: 130, y: 262 }, via: door(185), facing: "up", sit: true },
  { id: "reuniao-2", pos: { x: 270, y: 262 }, via: door(185), facing: "up", sit: true },
  { id: "reuniao-3", pos: { x: 200, y: 300 }, via: door(185), facing: "up" },
  // copa
  { id: "cafe", pos: { x: 122, y: 462 }, via: door(485), facing: "down" },
  { id: "copa-1", pos: { x: 200, y: 590 }, via: door(485), facing: "up" },
  { id: "copa-2", pos: { x: 300, y: 420 }, via: door(485), facing: "down", sit: true },
  // biblioteca
  { id: "livros-1", pos: { x: 140, y: 838 }, via: door(800, [{ x: 395, y: 690 }]), facing: "down", sit: true },
  { id: "livros-2", pos: { x: 262, y: 838 }, via: door(800, [{ x: 395, y: 690 }]), facing: "down", sit: true },
  { id: "livros-3", pos: { x: 200, y: 915 }, via: door(800, [{ x: 395, y: 690 }]), facing: "up" },
  // lounge
  { id: "sofa-1", pos: { x: 500, y: 785 }, via: [{ x: 500, y: 690 }], facing: "down", sit: true },
  { id: "sofa-2", pos: { x: 580, y: 785 }, via: [{ x: 580, y: 690 }], facing: "down", sit: true },
  { id: "sofa-3", pos: { x: 660, y: 785 }, via: [{ x: 660, y: 690 }], facing: "down", sit: true },
  { id: "poltrona", pos: { x: 790, y: 875 }, via: [{ x: 790, y: 690 }], facing: "down", sit: true },
  // pingue-pongue
  { id: "ping-l", pos: { x: 982, y: 872 }, via: [{ x: 982, y: 690 }], facing: "down" },
  { id: "ping-r", pos: { x: 1238, y: 872 }, via: [{ x: 1238, y: 690 }], facing: "down" },
  // fliperama
  { id: "arcade-1", pos: { x: 1400, y: 812 }, via: [{ x: 1400, y: 690 }], facing: "up" },
  { id: "arcade-2", pos: { x: 1480, y: 812 }, via: [{ x: 1480, y: 690 }], facing: "up" },
  // bebedouro, máquina e pufes
  { id: "agua", pos: { x: 1380, y: 178 }, via: [{ x: 1325, y: 178 }], facing: "up" },
  { id: "lanche", pos: { x: 1492, y: 178 }, via: [{ x: 1325, y: 178 }], facing: "up" },
  { id: "pufe-1", pos: { x: 1400, y: 395 }, via: [{ x: 1325, y: 395 }], facing: "down", sit: true },
  { id: "pufe-2", pos: { x: 1490, y: 445 }, via: [{ x: 1325, y: 445 }], facing: "down", sit: true },
  { id: "pufe-3", pos: { x: 1410, y: 535 }, via: [{ x: 1325, y: 535 }], facing: "down", sit: true },
  { id: "pufe-4", pos: { x: 1500, y: 595 }, via: [{ x: 1325, y: 595 }], facing: "down", sit: true },
];

/** Ponto do corredor de onde sai a rota (o ponto já está numa linha de corredor). */
function node(p: P): P {
  return XS.some((x) => Math.abs(x - p.x) < 1) ? { x: p.x, y: nearest(YS, p.y) } : { x: nearest(XS, p.x), y: p.y };
}
function project(p: P): P {
  const c = [...XS.map((x) => ({ x, y: clamp(p.y, YS[0], YS[2]) })), ...YS.map((y) => ({ x: clamp(p.x, XS[0], XS[2]), y }))];
  return c.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
}
function buildPath(fromVia: P[], to: Spot): P[] {
  const a = fromVia[fromVia.length - 1], b = to.via[to.via.length - 1];
  const na = node(a), nb = node(b);
  const pts = [...fromVia, na, { x: nb.x, y: na.y }, nb, ...[...to.via].reverse(), to.pos];
  return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.5);
}

type Runtime = { pos: P; path: P[]; at: Spot | null; goal: Spot | null; waitUntil: number; facing: "up" | "down"; moving: boolean };
const SPEED = 130; // unidades do mapa por segundo (passeio)
const RUN_SPEED = 420; // chamado para trabalhar: corre direto para a mesa

export function OfficeMap({ agents, ready, onOpen }: { agents: OfficeAgent[]; ready: boolean; onOpen: (slug: string) => void }) {
  const rt = useRef(new Map<string, Runtime>());
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const [, setFrame] = useState(0);

  // Mesa de cada agente: pela equipe; quem não estiver em nenhuma pega a primeira mesa livre.
  const deskOf = useRef(new Map<string, Desk>());
  if (deskOf.current.size !== agents.length) {
    const map = new Map<string, Desk>();
    const used = new Set<number>();
    agents.forEach((a) => {
      const p = PODS.findIndex((pod) => pod.slugs.includes(a.slug));
      if (p >= 0) { const i = p * 4 + PODS[p].slugs.indexOf(a.slug); map.set(a.slug, DESKS[i]); used.add(i); }
    });
    agents.forEach((a) => {
      if (map.has(a.slug)) return;
      const i = DESKS.findIndex((_, j) => !used.has(j));
      if (i >= 0) { map.set(a.slug, DESKS[i]); used.add(i); }
    });
    deskOf.current = map;
  }

  // Primeira vez: cada agente já aparece no lugar certo (mesa se ocupado, área comum se livre).
  if (ready) {
    for (const a of agents) {
      const desk = deskOf.current.get(a.slug);
      if (!desk || rt.current.has(a.slug)) continue;
      const taken = new Set([...rt.current.values()].map((r) => r.goal?.id));
      const free = IDLE_SPOTS.filter((s) => !taken.has(s.id));
      const spot = a.state === "idle" ? free[Math.floor(Math.random() * free.length)] ?? IDLE_SPOTS[0] : desk.seat;
      const now = performance.now();
      rt.current.set(a.slug, { pos: { ...spot.pos }, path: [], at: spot, goal: spot, waitUntil: now + 3000 + Math.random() * 9000, facing: spot.facing, moving: false });
    }
  }

  useEffect(() => {
    if (!ready) return;
    let raf = 0, last = performance.now();
    const taken = () => new Set([...rt.current.values()].map((r) => r.goal?.id).filter(Boolean) as string[]);
    const pickIdle = (current?: Spot | null) => {
      const t = taken();
      const free = IDLE_SPOTS.filter((s) => !t.has(s.id) && s.id !== current?.id);
      return free[Math.floor(Math.random() * free.length)] ?? IDLE_SPOTS[0];
    };
    const go = (r: Runtime, spot: Spot) => {
      const fromVia = r.path.length === 0 && r.at ? r.at.via : [project(r.pos)];
      r.path = buildPath(fromVia, spot);
      r.goal = spot;
      r.at = null;
    };
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let changed = false;
      for (const a of agentsRef.current) {
        const desk = deskOf.current.get(a.slug);
        if (!desk) continue;
        const r = rt.current.get(a.slug);
        if (!r) continue;
        const busy = a.state !== "idle";
        if (busy && r.goal?.id !== desk.seat.id) go(r, desk.seat);
        else if (!busy && (r.goal?.id === desk.seat.id || !r.goal) && (r.path.length > 0 || now > r.waitUntil)) go(r, pickIdle());
        else if (!busy && r.path.length === 0 && now > r.waitUntil) {
          if (Math.random() < 0.75) go(r, pickIdle(r.at));
          else r.waitUntil = now + 4000 + Math.random() * 6000;
        }

        if (r.path.length) {
          const target = r.path[0];
          const dx = target.x - r.pos.x, dy = target.y - r.pos.y;
          const toDesk = r.goal?.id === desk.seat.id && a.state !== "idle";
          const dist = Math.hypot(dx, dy), step = (toDesk ? RUN_SPEED : SPEED) * dt;
          if (dist <= step) {
            r.pos = { ...target };
            r.path.shift();
            if (!r.path.length) {
              r.at = r.goal;
              r.facing = r.goal?.facing ?? "down";
              r.waitUntil = now + 6000 + Math.random() * 12000;
            }
          } else {
            r.pos = { x: r.pos.x + (dx / dist) * step, y: r.pos.y + (dy / dist) * step };
            r.facing = dy < -Math.abs(dx) * 0.5 ? "up" : "down";
          }
          r.moving = r.path.length > 0;
          changed = true;
        } else if (r.moving) {
          r.moving = false;
          changed = true;
        }
      }
      if (changed) setFrame((f) => (f + 1) % 1_000_000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ready]);

  const placed = agents
    .map((a) => ({ a, r: rt.current.get(a.slug), desk: deskOf.current.get(a.slug) }))
    .filter((x): x is { a: OfficeAgent; r: Runtime; desk: Desk } => Boolean(x.r && x.desk));
  const seated = (x: (typeof placed)[number]) => !x.r.moving && x.r.at?.id === x.desk.seat.id;
  const pingL = placed.find((x) => !x.r.moving && x.r.at?.id === "ping-l");
  const pingR = placed.find((x) => !x.r.moving && x.r.at?.id === "ping-r");

  return (
    <svg viewBox="-60 -40 1720 1080" preserveAspectRatio="xMidYMid meet" className="h-full w-full select-none">
      <StaticMap />
      {/* telas dos computadores: acendem com o estado do agente sentado */}
      {placed.map(({ a, desk, r }) => {
        const on = seated({ a, desk, r });
        const st: OfficeState = on ? a.state : "idle";
        return (
          <g key={`screen-${a.slug}`}>
            <rect x={desk.x + 52} y={desk.y + 8} width="46" height="16" rx="2" fill={SCREEN[st]} className={on && st !== "idle" ? "office-lamp" : undefined} />
            {on && st === "tool" && [0, 1, 2].map((i) => <rect key={i} x={desk.x + 56} y={desk.y + 11 + i * 4} width={14 + ((i * 11) % 22)} height="1.8" fill="#d1fae5" className="office-dot" style={{ animationDelay: `${i * 0.2}s` }} />)}
          </g>
        );
      })}
      {pingL && pingR && (
        <circle r="5" fill="#fff" stroke="#f97316" strokeWidth="1.5">
          <animate attributeName="cx" values="1030;1190;1030" dur="1.4s" repeatCount="indefinite" />
          <animate attributeName="cy" values="842;834;842;850;842" dur="1.4s" repeatCount="indefinite" />
        </circle>
      )}
      {[...placed].sort((p, q) => p.r.pos.y - q.r.pos.y).map(({ a, r, desk }) => (
        <Avatar
          key={a.slug}
          agent={a}
          pos={r.pos}
          facing={r.facing}
          moving={r.moving}
          sitting={!r.moving && Boolean(r.at?.sit)}
          atDesk={seated({ a, r, desk })}
          onClick={() => onOpen(a.slug)}
        />
      ))}
    </svg>
  );
}

function shade(hex: string, amount = 0.22) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.round(v * (1 - amount)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

function Avatar({ agent, pos, facing, moving, sitting, atDesk, onClick }: {
  agent: OfficeAgent; pos: P; facing: "up" | "down"; moving: boolean; sitting: boolean; atDesk: boolean; onClick: () => void;
}) {
  const { color, state } = agent;
  const dark = shade(color);
  const name = agent.name;
  const tagW = name.length * 6.6 + 26;
  const bubble = atDesk || state === "idle" ? agent.bubble : "Indo trabalhar!";
  const bubbleText = bubble && bubble.length > 34 ? `${bubble.slice(0, 33)}…` : bubble;
  const bubbleW = bubbleText ? bubbleText.length * 6.1 + 20 : 0;
  const sitDy = sitting ? 5 : 0;
  const working = atDesk && (state === "tool" || state === "thinking");
  return (
    <g transform={`translate(${pos.x.toFixed(1)} ${pos.y.toFixed(1)})`} onClick={onClick} className="office-agent" style={{ cursor: "pointer" }}>
      <title>{agent.title}</title>
      <rect x="-22" y="-100" width="44" height="104" fill="transparent" />
      <g transform="scale(1.4)">
        <ellipse cx="0" cy="0" rx="11" ry="3.8" fill="#000" opacity="0.18" />
        {!sitting && (
          <g fill={dark}>
            <rect x="-7" y="-9" width="5" height="9" rx="2" className={moving ? "office-walk-a" : undefined} />
            <rect x="2" y="-9" width="5" height="9" rx="2" className={moving ? "office-walk-b" : undefined} />
          </g>
        )}
        <g transform={`translate(0 ${sitDy})`} className={working ? "office-bob" : moving ? undefined : "office-breathe"}>
          <rect x="-13" y="-22" width="4.5" height="11" rx="2.2" fill={dark} className={working ? "office-type" : undefined} />
          <rect x="8.5" y="-22" width="4.5" height="11" rx="2.2" fill={dark} className={working ? "office-type office-type-b" : undefined} />
          <rect x="-10" y="-25" width="20" height="17" rx="6" fill={color} />
          {facing === "down" && <circle cx="0" cy="-17" r="3" fill="#fff" opacity="0.85" />}
          <rect x="-12" y="-46" width="24" height="21" rx="7" fill={color} />
          <rect x="-12" y="-46" width="24" height="6" rx="3" fill="#fff" opacity="0.16" />
          {facing === "down" ? (
            <g>
              <rect x="-8.5" y="-42" width="17" height="13" rx="4" fill="#1d1530" />
              {state === "failed" && atDesk ? (
                <g stroke="#fca5a5" strokeWidth="1.4" strokeLinecap="round"><path d="M-6 -39 l3 3 M-3 -39 l-3 3 M3 -39 l3 3 M6 -39 l-3 3" /></g>
              ) : state === "waiting_approval" && atDesk ? (
                <g stroke="#9ef0ff" strokeWidth="1.4" fill="none" strokeLinecap="round"><path d="M-6 -36 q1.8 -2.6 3.6 0 M2.4 -36 q1.8 -2.6 3.6 0" /></g>
              ) : (
                <g fill="#9ef0ff" className="office-blink-eyes"><rect x="-6" y="-39.5" width="3.4" height="4.6" rx="1.4" /><rect x="2.6" y="-39.5" width="3.4" height="4.6" rx="1.4" /></g>
              )}
              <rect x="-2.5" y="-33" width="5" height="1.2" rx="0.6" fill="#9ef0ff" opacity="0.8" />
            </g>
          ) : (
            <rect x="-7" y="-41" width="14" height="9" rx="3" fill={dark} opacity="0.45" />
          )}
          <line x1="0" y1="-46" x2="0" y2="-52" stroke="#4b5563" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="0" cy="-53" r="2.8" fill={LAMP[state]} className={state !== "idle" ? "office-lamp" : undefined} />
        </g>
      </g>
      {/* crachá com o nome */}
      <g transform={`translate(0 ${atDesk ? 18 : -92 + sitDy})`}>
        <rect x={-tagW / 2} y="-10" width={tagW} height="19" rx="9.5" fill="#2e2440" opacity="0.92" />
        <circle cx={-tagW / 2 + 11} cy="-0.5" r="4" fill={LAMP[state]} />
        <text x={-tagW / 2 + 19} y="3.6" fontSize="11.5" fontWeight="700" fill="#fff" fontFamily="Montserrat, system-ui, sans-serif">{name}</text>
      </g>
      {bubbleText && state !== "idle" && (
        <g transform={`translate(0 ${atDesk ? 44 : -118 + sitDy})`} className="office-float">
          <rect x={-bubbleW / 2} y="-12" width={bubbleW} height="22" rx="8" fill="#fff" stroke={LAMP[state]} strokeWidth="2" />
          {!atDesk && <path d="M-5 10 l5 6 l5 -6 z" fill="#fff" />}
          <text x="0" y="3.5" textAnchor="middle" fontSize="11" fontWeight="600" fill="#2e2440" fontFamily="Montserrat, system-ui, sans-serif">{bubbleText}</text>
        </g>
      )}
    </g>
  );
}

// ─── Cenário (não muda: memo para não redesenhar a cada quadro) ─────────────

const StaticMap = memo(function StaticMap() {
  const wall = "#4c3d6b";
  const tree = (x: number, y: number, s = 1) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="0" cy="34" rx="22" ry="7" fill="#000" opacity="0.12" />
      <rect x="-4" y="14" width="8" height="20" fill="#8b5a2b" />
      <circle cx="-10" cy="4" r="16" fill="#4ade80" />
      <circle cx="10" cy="2" r="17" fill="#22c55e" />
      <circle cx="0" cy="-12" r="17" fill="#4ade80" />
      <circle cx="-4" cy="-16" r="6" fill="#86efac" opacity="0.8" />
    </g>
  );
  const plant = (x: number, y: number, s = 1) => (
    <g key={`p${x}-${y}`} transform={`translate(${x} ${y}) scale(${s})`}>
      <circle cx="-7" cy="-6" r="9" fill="#16a34a" />
      <circle cx="7" cy="-7" r="9" fill="#22c55e" />
      <circle cx="0" cy="-14" r="9" fill="#4ade80" />
      <rect x="-9" y="0" width="18" height="13" rx="3" fill="#7c00ae" />
    </g>
  );
  return (
    <g>
      <defs>
        <pattern id="office-planks" width="120" height="26" patternUnits="userSpaceOnUse">
          <rect width="120" height="26" fill="#f3e6d0" />
          <rect y="24" width="120" height="2" fill="#e6d3b3" />
          <rect x="70" width="2" height="24" fill="#e9d8bb" />
        </pattern>
        <pattern id="office-tiles" width="28" height="28" patternUnits="userSpaceOnUse">
          <rect width="28" height="28" fill="#f8fafc" />
          <rect width="14" height="14" fill="#e2e8f0" />
          <rect x="14" y="14" width="14" height="14" fill="#e2e8f0" />
        </pattern>
        <pattern id="office-grass" width="40" height="40" patternUnits="userSpaceOnUse">
          <rect width="40" height="40" fill="#a3d98a" />
          <path d="M8 12 l2 -5 l2 5 M28 30 l2 -5 l2 5" stroke="#86c96b" strokeWidth="1.5" fill="none" />
        </pattern>
      </defs>
      <rect x="-60" y="-40" width="1720" height="1080" fill="url(#office-grass)" />
      {[[-28, 110], [-22, 330], [-30, 560], [-24, 800], [-20, 1010], [1622, 150], [1628, 400], [1618, 650], [1626, 900], [300, -18], [1200, 1014], [700, 1016]].map(([x, y]) => tree(x, y, 0.9))}

      {/* prédio */}
      <rect x="46" y="48" width="1520" height="920" rx="6" fill="#000" opacity="0.12" />
      <rect x="40" y="40" width="1520" height="920" rx="6" fill="url(#office-planks)" />
      <rect x="40" y="40" width="320" height="290" fill="#ece6f6" />
      <rect x="40" y="330" width="320" height="310" fill="url(#office-tiles)" />
      <rect x="40" y="640" width="320" height="320" fill="#efe2cb" />

      {/* janelas e placa da Alle na parede de cima */}
      {[470, 650, 1010, 1190].map((x) => <rect key={x} x={x} y="34" width="120" height="12" rx="3" fill="#bfe6ff" stroke="#fff" strokeWidth="2" />)}
      <rect x="788" y="50" width="174" height="40" rx="10" fill="#fff" stroke="#e9d5ff" strokeWidth="2" />
      <image href="/logo.png" x="796" y="54" width="32" height="32" preserveAspectRatio="xMidYMid meet" />
      <text x="836" y="78" fontFamily="'Bebas Neue', Impact, sans-serif" fontSize="23" fill="#7c00ae" letterSpacing="1">ALLE <tspan fill="#ff7300">ENERGIA</tspan></text>

      {/* equipes */}
      {PODS.map((pod) => (
        <g key={pod.name}>
          <rect x={pod.x} y={pod.y} width="420" height="270" rx="18" fill={pod.fill} stroke={pod.edge} strokeWidth="3" />
          <text x={pod.x + 16} y={pod.y + 24} fontSize="14" fontWeight="800" fill={pod.ink} fontFamily="Montserrat, system-ui, sans-serif" letterSpacing="0.5">{pod.name.toUpperCase()}</text>
        </g>
      ))}
      {DESKS.map((d, i) => (
        <g key={i}>
          <circle cx={d.x + 75} cy={d.y + 94} r="16" fill="#3f3557" />
          <rect x={d.x + 61} y={d.y + 104} width="28" height="7" rx="3.5" fill="#2e2440" />
          <rect x={d.x} y={d.y} width="150" height="50" rx="7" fill="#fff" stroke="#d6c7b5" strokeWidth="2" />
          <rect x={d.x + 49} y={d.y + 5} width="52" height="22" rx="3" fill="#1f2937" />
          <rect x={d.x + 70} y={d.y + 27} width="10" height="4" fill="#6b7280" />
          <rect x={d.x + 52} y={d.y + 34} width="46" height="8" rx="2" fill="#cbd5e1" />
          {i % 3 === 0 ? plant(d.x + 20, d.y + 26, 0.7) : i % 3 === 1 ? <g><circle cx={d.x + 22} cy={d.y + 26} r="7" fill="#fff" stroke="#e5e7eb" strokeWidth="2" /><circle cx={d.x + 22} cy={d.y + 26} r="4" fill="#92400e" /></g> : <g><rect x={d.x + 10} y={d.y + 14} width="24" height="7" rx="1.5" fill="#ff9a3c" /><rect x={d.x + 12} y={d.y + 22} width="22" height="7" rx="1.5" fill="#7c00ae" /></g>}
          {i % 2 === 0 ? <rect x={d.x + 112} y={d.y + 12} width="22" height="26" rx="2" fill="#fef3c7" stroke="#fcd34d" /> : <circle cx={d.x + 125} cy={d.y + 25} r="7" fill="#fff" stroke="#e5e7eb" strokeWidth="2" />}
        </g>
      ))}

      {/* sala de reunião */}
      <rect x="140" y="44" width="120" height="8" rx="2" fill="#1f2937" />
      <rect x="46" y="110" width="7" height="110" rx="2" fill="#fff" stroke="#cbd5e1" />
      {[150, 200, 250].map((x) => <circle key={`t${x}`} cx={x} cy="128" r="12" fill="#3f3557" />)}
      {[150, 200, 250].map((x) => <circle key={`b${x}`} cx={x} cy="234" r="12" fill="#3f3557" />)}
      <rect x="110" y="140" width="180" height="82" rx="16" fill="#b98352" />
      <rect x="118" y="148" width="164" height="66" rx="12" fill="#c9935f" />
      <rect x="180" y="170" width="40" height="22" rx="3" fill="#e5e7eb" />
      <text x="56" y="316" fontSize="13" fontWeight="800" fill="#7c6a99" fontFamily="Montserrat, system-ui, sans-serif">SALA DE REUNIÃO</text>

      {/* copa */}
      <rect x="44" y="346" width="54" height="280" rx="4" fill="#cbd5e1" />
      <rect x="46" y="348" width="50" height="62" rx="4" fill="#f1f5f9" stroke="#94a3b8" />
      <rect x="88" y="362" width="3" height="18" rx="1.5" fill="#94a3b8" />
      <rect x="54" y="430" width="34" height="28" rx="4" fill="#374151" />
      <circle cx="80" cy="440" r="3" fill="#ef4444" />
      <rect x="58" y="448" width="10" height="8" rx="2" fill="#fff" />
      <rect x="54" y="490" width="34" height="44" rx="6" fill="#94a3b8" />
      <circle cx="71" cy="512" r="9" fill="#e2e8f0" />
      <circle cx="220" cy="500" r="36" fill="#fff" stroke="#d6c7b5" strokeWidth="3" />
      <circle cx="220" cy="500" r="8" fill="#fde68a" />
      {[[170, 515], [270, 515], [220, 452]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="11" fill="#ff9a3c" />)}
      <text x="56" y="626" fontSize="13" fontWeight="800" fill="#64748b" fontFamily="Montserrat, system-ui, sans-serif">COPA</text>

      {/* biblioteca */}
      <rect x="54" y="660" width="292" height="26" rx="3" fill="#8b5a2b" />
      {Array.from({ length: 26 }).map((_, i) => <rect key={i} x={58 + i * 11} y="663" width="8" height="20" rx="1" fill={["#7c00ae", "#ff7300", "#38bdf8", "#22c55e", "#f472b6"][i % 5]} />)}
      <circle cx="200" cy="820" r="82" fill="#d8b4fe" opacity="0.45" />
      <rect x="115" y="788" width="50" height="46" rx="14" fill="#a23fd6" />
      <rect x="237" y="788" width="50" height="46" rx="14" fill="#a23fd6" />
      <circle cx="200" cy="858" r="16" fill="#b98352" />
      {plant(320, 930)}
      <text x="56" y="950" fontSize="13" fontWeight="800" fill="#8b6b4a" fontFamily="Montserrat, system-ui, sans-serif">BIBLIOTECA</text>

      {/* lounge */}
      <rect x="420" y="712" width="430" height="230" rx="36" fill="#fde7d4" stroke="#fdba74" strokeWidth="3" />
      <rect x="450" y="726" width="250" height="46" rx="14" fill="#7c00ae" />
      {[0, 1, 2].map((i) => <rect key={i} x={462 + i * 80} y="740" width="68" height="26" rx="9" fill="#a23fd6" />)}
      <rect x="540" y="830" width="130" height="52" rx="12" fill="#b98352" />
      <rect x="590" y="846" width="26" height="18" rx="3" fill="#fff" />
      <rect x="762" y="840" width="56" height="44" rx="14" fill="#ff7300" />
      <rect x="560" y="944" width="200" height="10" rx="2" fill="#1f2937" />
      {plant(440, 925)}
      <text x="720" y="704" fontSize="13" fontWeight="800" fill="#c2410c" fontFamily="Montserrat, system-ui, sans-serif">LOUNGE</text>

      {/* pingue-pongue */}
      <rect x="900" y="740" width="420" height="200" rx="18" fill="#dbeafe" stroke="#93c5fd" strokeWidth="3" />
      <rect x="1010" y="795" width="200" height="100" rx="6" fill="#16a34a" stroke="#fff" strokeWidth="3" />
      <line x1="1110" y1="795" x2="1110" y2="895" stroke="#fff" strokeWidth="4" />
      <line x1="1010" y1="845" x2="1210" y2="845" stroke="#fff" strokeWidth="1.5" opacity="0.7" />
      <circle cx="1000" cy="900" r="7" fill="#ef4444" />
      <text x="914" y="764" fontSize="13" fontWeight="800" fill="#1d4ed8" fontFamily="Montserrat, system-ui, sans-serif">PINGUE-PONGUE</text>

      {/* fliperama */}
      {[1380, 1460].map((x, i) => (
        <g key={x}>
          <rect x={x} y="722" width="42" height="58" rx="6" fill="#2e2440" />
          <rect x={x + 6} y="728" width="30" height="22" rx="3" fill={i ? "#f472b6" : "#38bdf8"} className="office-twinkle" />
          <circle cx={x + 14} cy="764" r="4" fill="#ff7300" />
          <circle cx={x + 28} cy="764" r="3" fill="#a3e635" />
        </g>
      ))}

      {/* bebedouro, máquina de lanches, pufes */}
      <rect x="1362" y="96" width="36" height="46" rx="8" fill="#e0f2fe" stroke="#7dd3fc" strokeWidth="2" />
      <circle cx="1380" cy="110" r="10" fill="#7dd3fc" />
      <rect x="1464" y="70" width="58" height="76" rx="8" fill="#7c00ae" />
      <rect x="1472" y="78" width="30" height="56" rx="3" fill="#ede9fe" />
      {[0, 1, 2, 3].map((i) => <rect key={i} x="1476" y={84 + i * 12} width="22" height="6" rx="2" fill={["#ff9a3c", "#f472b6", "#22c55e", "#38bdf8"][i]} />)}
      {[[1400, 385, "#ff9a3c"], [1490, 435, "#a23fd6"], [1410, 525, "#38bdf8"], [1500, 585, "#f472b6"]].map(([x, y, c]) => (
        <g key={`${x}${y}`}>
          <ellipse cx={x as number} cy={y as number} rx="26" ry="22" fill={c as string} />
          <ellipse cx={(x as number) - 6} cy={(y as number) - 6} rx="10" ry="7" fill="#fff" opacity="0.25" />
        </g>
      ))}
      {plant(1540, 300, 1.3)}
      {plant(1350, 660, 1.2)}
      {plant(1300, 96, 1)}
      {plant(410, 380, 1)}

      {/* paredes */}
      <rect x="40" y="40" width="1520" height="920" rx="6" fill="none" stroke={wall} strokeWidth="12" />
      <path d={`M40 330 H360 M40 640 H360 M360 40 V160 M360 210 V460 M360 510 V775 M360 825 V960`} stroke={wall} strokeWidth="10" fill="none" />
      {[160, 460, 775].map((y) => <rect key={y} x="354" y={y + 4} width="12" height="42" rx="3" fill="#e9d5ff" />)}
    </g>
  );
});
