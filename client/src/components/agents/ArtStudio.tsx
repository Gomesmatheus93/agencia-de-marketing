import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
  ArrowDownToLine, ArrowUpToLine, Circle, Copy, Download, Eye, EyeOff, FlipHorizontal2, FlipVertical2, GripVertical, Group,
  Image as ImageIcon, ImagePlus, Layers, Loader2, Lock, LockOpen, Maximize, Minus, PaintBucket, Plus, Redo2, RotateCw, Search,
  Shapes, SlidersHorizontal, Sparkles, Square, Star, Trash2, Triangle, Type, Undo2, Ungroup, Upload, X, ZoomIn, ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

// Estúdio de artes (estilo Canva): a arte é um SVG e o estúdio mexe nele direto,
// com alças para redimensionar e girar, texto editável na própria arte, guias de
// alinhamento, camadas, zoom e biblioteca de elementos da marca. Ao salvar, o
// servidor renderiza o PNG com o mesmo motor dos agentes, então o resultado bate
// com o que se vê aqui.

export type ArtTarget = { kind: "slide" | "frame" | "post"; index?: number };

/** Fonte genérica de SVG: permite abrir o mesmo estúdio fora das artes dos agentes (ex.: mídia kit). */
export type SvgSource = {
  title?: string;
  svg: string | null | undefined;
  loading: boolean;
  saving: boolean;
  save: (svg: string) => Promise<void>;
  /** Volta para o modelo/versão anterior (opcional). */
  undo?: { label: string; run: () => Promise<void> };
  emptyMessage?: string;
};

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK = "http://www.w3.org/1999/xlink";
const ASSETS = "/api/design-assets/assets";

type Asset = { href: string; label: string; w: number; h: number; group: "Logos" | "Raios" | "Ane" | "Ícones 3D" | "Fundos" };
export const BRAND_IMAGES: Asset[] = [
  { href: "alle:logo", label: "Logo (fundo claro)", w: 1200, h: 353, group: "Logos" },
  { href: "alle:logo-branco", label: "Logo branco (raio laranja)", w: 1200, h: 353, group: "Logos" },
  { href: "alle:logo-branco-limpo", label: "Logo branco sem a frase", w: 1200, h: 353, group: "Logos" },
  { href: "alle:logo-mono", label: "Logo todo branco (fundo laranja)", w: 1200, h: 353, group: "Logos" },
  { href: "alle:allpfit-branco", label: "Allp Fit laranja e branca (só parceria)", w: 1279, h: 276, group: "Logos" },
  { href: "alle:allpfit-mono", label: "Allp Fit todo branco (só parceria)", w: 1271, h: 275, group: "Logos" },
  { href: "alle:allpfit", label: "Allp Fit colorido (só parceria)", w: 1271, h: 275, group: "Logos" },
  { href: "alle:allpfit-roxo", label: "Allp Fit roxa (só parceria)", w: 1271, h: 275, group: "Logos" },
  { href: "alle:raio", label: "Raio colorido", w: 376, h: 600, group: "Raios" },
  { href: "alle:raio-branco", label: "Raio branco e laranja", w: 376, h: 600, group: "Raios" },
  { href: "alle:raio-mono", label: "Raio todo branco", w: 376, h: 600, group: "Raios" },
  { href: "alle:ane", label: "Braços cruzados", w: 848, h: 997, group: "Ane" },
  { href: "alle:ane-solto", label: "Cabelo solto", w: 880, h: 994, group: "Ane" },
  { href: "alle:ane-caneca", label: "Com a caneca", w: 1016, h: 1020, group: "Ane" },
  { href: "alle:ane-ombro", label: "Por cima do ombro", w: 742, h: 1020, group: "Ane" },
  { href: "alle:ane-tablet", label: "Com o tablet da fatura", w: 900, h: 1297, group: "Ane" },
  { href: "alle:ane-sorrindo", label: "Sorrindo, cabelo solto", w: 874, h: 1006, group: "Ane" },
  { href: "alle:ane-queixo", label: "Mão no queixo", w: 883, h: 1000, group: "Ane" },
  { href: "alle:ane-costas", label: "Olhando para trás", w: 773, h: 1020, group: "Ane" },
  { href: "alle:ane-rabo", label: "Rabo de cavalo, braços cruzados", w: 842, h: 998, group: "Ane" },
  { href: "alle:ane-ombro-2", label: "De costas, por cima do ombro", w: 718, h: 999, group: "Ane" },
  { href: "alle:ane-solta", label: "Cabelo solto, de frente (borda direita)", w: 866, h: 1000, group: "Ane" },
  { href: "alle:ane-coque-2", label: "Coque, braços cruzados", w: 872, h: 1000, group: "Ane" },
  { href: "alle:ane-oculos-2", label: "Ajustando os óculos", w: 997, h: 1000, group: "Ane" },
  { href: "alle:ane-tras", label: "Olhando para trás, cabelo solto", w: 746, h: 1000, group: "Ane" },
  { href: "alle:ane-polo", label: "Camisa polo da Alle", w: 732, h: 1000, group: "Ane" },
  ...([
    ["alvo", 362, 297], ["cadeado", 261, 319], ["calendario", 309, 346], ["carteira", 335, 346], ["celular", 261, 328], ["chave", 297, 204],
    ["check", 272, 196], ["conversa", 327, 297], ["coracao", 326, 324], ["documento", 338, 336], ["escudo", 288, 330], ["estrela", 303, 309],
    ["foguete", 282, 287], ["grafico", 311, 329], ["halter", 349, 271], ["joinha", 366, 307], ["lampada", 328, 322], ["megafone", 319, 335],
    ["mensagem", 312, 301], ["presente", 331, 323], ["qr-code", 301, 330], ["raio", 195, 347], ["relogio", 287, 350], ["saco-dinheiro", 309, 331],
  ] as const).map(([n, w, h]): Asset => ({ href: `alle:icone-${n}`, label: n === "qr-code" ? "QR code" : n.replace("-", " "), w, h, group: "Ícones 3D" })),
  { href: "alle:fundo-branco", label: "Fundo branco (com logo e card)", w: 1080, h: 1350, group: "Fundos" },
  { href: "alle:fundo-branco-sem-logo", label: "Fundo branco sem logo", w: 1080, h: 1350, group: "Fundos" },
  { href: "alle:fundo-roxo", label: "Fundo roxo (com logo e card)", w: 1080, h: 1350, group: "Fundos" },
  { href: "alle:fundo-roxo-sem-logo", label: "Fundo roxo sem logo", w: 1080, h: 1350, group: "Fundos" },
];
const assetUrl = (href: string) => `${ASSETS}/${href.slice(5)}.png`;

const PALETTE = ["#3d0b80", "#5A16A8", "#7c00ae", "#B98AE0", "#E9D7F7", "#ff7300", "#ffa040", "#ff5a00", "#1E0A01", "#FFFFFF", "#FFF8F2", "#000000"];
const WEIGHTS = [["300", "Fina"], ["400", "Normal"], ["500", "Média"], ["600", "Semi"], ["700", "Negrito"], ["800", "Extra"], ["900", "Black"]] as const;
const FONT_FACES = [["Light", 300], ["Regular", 400], ["Medium", 500], ["SemiBold", 600], ["Bold", 700], ["ExtraBold", 800], ["Black", 900]]
  .map(([n, w]) => `@font-face{font-family:"Montserrat";font-weight:${w};src:url("/api/design-assets/fonts/Montserrat-${n}.otf") format("opentype");}`)
  .join("") + `@font-face{font-family:"Bebas Neue";src:url("/api/design-assets/fonts/BebasNeue-Regular.ttf") format("truetype");}`;
const FONTS = [["Bebas Neue", "Bebas Neue (títulos)"], ["Montserrat", "Montserrat (texto)"]] as const;

const SELECTABLE = new Set(["rect", "circle", "ellipse", "path", "polygon", "polyline", "line", "image", "text", "use"]);
const NON_VISUAL = new Set(["defs", "style", "title", "desc", "metadata", "mask", "clipPath", "linearGradient", "radialGradient", "filter", "pattern", "symbol"]);
const COLOR_ATTRS = ["fill", "stroke"] as const;
const SHADOW_ID = "studio-sombra";

// Filho direto de um grupo, guardado ao começar a esticar o grupo pela lateral.
type GroupKid = { el: SVGGraphicsElement; transform: string | null; attrs: Record<string, string | null>; stretch: boolean; box: { x: number; y: number; w: number; h: number } };

type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type Box = { x: number; y: number; w: number; h: number };
type Pt = { x: number; y: number };
type Guide = { x?: number; y?: number };

// ─── Utilidades de SVG ────────────────────────────────────────────────────────

const num = (v: string | null | undefined, d = 0) => (v == null || v === "" || Number.isNaN(Number(v)) ? d : Number(v));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

export function toHex(color: string | null): string {
  if (!color) return "#000000";
  if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(color)) return `#${color.slice(1).split("").map((c) => c + c).join("")}`.toLowerCase();
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return "#000000";
  ctx.fillStyle = color;
  return ctx.fillStyle.startsWith("#") ? ctx.fillStyle : "#000000";
}

const hrefOf = (el: Element) => el.getAttribute("data-src") ?? el.getAttribute("href") ?? el.getAttributeNS(XLINK, "href") ?? "";

/** Mostra a imagem no navegador; o endereço original (alle:…) fica em data-src para salvar. */
function setImageHref(el: Element, href: string) {
  el.removeAttributeNS(XLINK, "href");
  el.setAttribute("data-src", href);
  el.setAttribute("href", href.startsWith("alle:") ? assetUrl(href) : href);
}

const ownMatrix = (el: SVGGraphicsElement) => {
  const m = el.transform.baseVal.consolidate()?.matrix;
  return m ? DOMMatrix.fromMatrix(m) : new DOMMatrix();
};
function setMatrix(el: Element, m: DOMMatrix) {
  if (m.isIdentity) { el.removeAttribute("transform"); return; }
  el.setAttribute("transform", `matrix(${r4(m.a)} ${r4(m.b)} ${r4(m.c)} ${r4(m.d)} ${r4(m.e)} ${r4(m.f)})`);
}

/**
 * Limpa o SVG antes de ir para a página: o desenho vem do banco (feito por um
 * agente que lê conteúdo público, ou salvo pela equipe), então nada de script,
 * atributos on… nem links que não sejam imagem.
 */
function sanitize(root: Element) {
  root.querySelectorAll("script, foreignObject, iframe, object, embed, animate, set, animateTransform, animateMotion").forEach((n) => n.remove());
  for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) { el.removeAttribute(attr.name); continue; }
      if (name === "href" || name === "xlink:href" || name === "data-src") {
        const v = attr.value.trim();
        const ok = /^(https:\/\/|data:image\/(png|jpeg|webp|gif);|alle:[a-z0-9-]+$|#)/i.test(v) || v.startsWith(`${ASSETS}/`);
        if (!ok) el.removeAttribute(attr.name);
      }
    }
  }
}

const isBackground = (el: Element, w: number, h: number) =>
  el.tagName === "rect" && num(el.getAttribute("x")) <= 0 && num(el.getAttribute("y")) <= 0
  && num(el.getAttribute("width")) >= w && num(el.getAttribute("height")) >= h && !el.getAttribute("transform");
const isLocked = (el: Element | null) => !!el?.closest("[data-locked]");
const isHidden = (el: Element) => el.getAttribute("visibility") === "hidden" || el.getAttribute("display") === "none";

function layerName(el: Element, w: number, h: number): string {
  const custom = el.getAttribute("data-name");
  if (custom) return custom;
  if (isBackground(el, w, h)) return "Fundo";
  if (el.tagName === "text") return `“${(el.textContent ?? "").trim().slice(0, 28) || "Texto"}”`;
  if (el.tagName === "image") {
    const src = hrefOf(el);
    const a = BRAND_IMAGES.find((b) => b.href === src);
    return a ? (a.group === "Ane" ? `Ane · ${a.label}` : a.group === "Ícones 3D" ? `Ícone · ${a.label}` : a.label) : "Imagem";
  }
  if (el.tagName === "g") {
    const t = el.querySelector("text")?.textContent?.trim();
    return t ? `Grupo · “${t.slice(0, 22)}”` : `Grupo (${el.children.length})`;
  }
  return ({ rect: "Retângulo", circle: "Círculo", ellipse: "Elipse", path: "Forma", polygon: "Forma", polyline: "Linha", line: "Linha", use: "Elemento" } as Record<string, string>)[el.tagName] ?? el.tagName;
}

// ─── Estúdio ──────────────────────────────────────────────────────────────────

type LeftTab = "elementos" | "texto" | "formas" | "fundos" | "uploads";
type RightTab = "props" | "camadas";

export function ArtStudio({ threadId = 0, target = { kind: "post" }, onClose, onSaved, adapter }: { threadId?: number; target?: ArtTarget; onClose: () => void; onSaved: () => void; adapter?: SvgSource }) {
  const utils = trpc.useUtils();
  const query = { threadId, target: { kind: target.kind, index: target.index ?? 0 } };
  const remote = trpc.agents.artSource.useQuery(query, { refetchOnWindowFocus: false, enabled: !adapter });
  const saveRemote = trpc.agents.saveArt.useMutation();
  const undoRemote = trpc.agents.undoArtEdit.useMutation();
  const preview = trpc.agents.renderArtPreview.useMutation();
  const source = adapter
    ? { data: adapter.svg ? { svg: adapter.svg, canUndo: !!adapter.undo } : undefined, isLoading: adapter.loading }
    : remote;
  const saving = adapter ? adapter.saving : saveRemote.isPending;

  const viewportRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const size = useRef({ w: 1080, h: 1350 });
  const nextId = useRef(1);
  const history = useRef<{ stack: string[]; pos: number }>({ stack: [], pos: -1 });
  const clipboard = useRef<string[]>([]);
  const gesture = useRef<null | {
    kind: "move" | "resize" | "rotate" | "marquee" | "pending-bg" | "pan";
    start: Pt; moved: boolean; shift: boolean;
    items?: Array<{ el: SVGGraphicsElement; base: string | null; parentFromRoot: DOMMatrix }>;
    startBox?: Box; snapTargets?: { xs: number[]; ys: number[] };
    el?: SVGGraphicsElement; handle?: Handle; baseM?: DOMMatrix; inv?: DOMMatrix; bbox?: DOMRect; anchor?: Pt; from?: Pt;
    attrs?: Record<string, string | null>; kids?: GroupKid[]; center?: Pt; parentInv?: DOMMatrix; startAngle?: number;
    scroll?: Pt; bg?: SVGGraphicsElement | null; additive?: boolean;
  }>(null);

  const [selected, setSelected] = useState<SVGGraphicsElement[]>([]);
  const [hover, setHover] = useState<SVGGraphicsElement | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [angleTip, setAngleTip] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<SVGTextElement | null>(null);
  const [zoom, setZoom] = useState(0.5);
  const [fitZoom, setFitZoom] = useState(0.5);
  const [version, setVersion] = useState(0);
  const [rev, setRev] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leftTab, setLeftTab] = useState<LeftTab | null>("elementos");
  const [rightTab, setRightTab] = useState<RightTab>("props");
  const [uploads, setUploads] = useState<Array<{ url: string; w: number; h: number }>>([]);
  const [spaceDown, setSpaceDown] = useState(false);
  const bump = () => setVersion((v) => v + 1);
  const single = selected.length === 1 ? selected[0] : null;
  const W = size.current.w, H = size.current.h;

  const tag = (el: Element) => { if (!el.getAttribute("data-eid")) el.setAttribute("data-eid", String(nextId.current++)); };

  // ── Histórico ──
  const snapshot = useCallback(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const h = history.current;
    h.stack = h.stack.slice(0, h.pos + 1);
    h.stack.push(svg.innerHTML);
    if (h.stack.length > 150) h.stack.shift();
    h.pos = h.stack.length - 1;
    setDirty(h.pos > 0);
  }, []);
  const commit = useCallback(() => { snapshot(); bump(); }, [snapshot]);
  const restore = (pos: number) => {
    const svg = svgRef.current;
    const h = history.current;
    if (!svg || pos < 0 || pos >= h.stack.length) return;
    const ids = selected.map((s) => s.getAttribute("data-eid"));
    svg.innerHTML = h.stack[pos];
    sanitize(svg);
    h.pos = pos;
    setSelected(ids.map((id) => svg.querySelector(`[data-eid="${id}"]`) as SVGGraphicsElement | null).filter((x): x is SVGGraphicsElement => !!x));
    setEditingText(null);
    setDirty(pos > 0);
    setRev((r) => r + 1);
    bump();
  };

  // ── Monta o SVG ──
  useEffect(() => {
    const host = hostRef.current;
    const raw = source.data?.svg;
    if (!host || !raw) return;
    const doc = new DOMParser().parseFromString(raw, "image/svg+xml");
    const root = doc.documentElement;
    if (root.tagName !== "svg" || doc.querySelector("parsererror")) { setError("Não consegui ler o desenho desta arte."); return; }
    sanitize(root);
    const svg = document.importNode(root, true) as unknown as SVGSVGElement;
    const vb = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
    size.current = { w: vb[2] || num(svg.getAttribute("width"), 1080), h: vb[3] || num(svg.getAttribute("height"), 1350) };
    if (!svg.getAttribute("viewBox")) svg.setAttribute("viewBox", `0 0 ${size.current.w} ${size.current.h}`);
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.setAttribute("style", "width:100%;height:100%;display:block;user-select:none;overflow:hidden");
    svg.querySelectorAll("*").forEach(tag);
    svg.querySelectorAll("image").forEach((im) => setImageHref(im, hrefOf(im)));
    host.replaceChildren(svg);
    svgRef.current = svg;
    history.current = { stack: [svg.innerHTML], pos: 0 };
    setSelected([]);
    setDirty(false);
    fit();
    bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.data?.svg]);

  // ── Zoom ──
  const fit = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const z = Math.max(0.1, Math.min((vp.clientWidth - 64) / size.current.w, (vp.clientHeight - 64) / size.current.h));
    setFitZoom(z);
    setZoom(z);
  }, []);
  useEffect(() => {
    const onResize = () => { fit(); bump(); };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [fit]);
  const zoomBy = (f: number) => setZoom((z) => Math.min(4, Math.max(0.1, z * f)));
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, []);
  useLayoutEffect(() => { bump(); }, [zoom]);

  // ── Coordenadas ──
  const rootInv = () => svgRef.current!.getScreenCTM()!.inverse();
  const toRootPt = (x: number, y: number): Pt => { const p = new DOMPoint(x, y).matrixTransform(rootInv()); return { x: p.x, y: p.y }; };
  /** Cantos do elemento no espaço da arte (considera rotação e grupos). */
  const cornersOf = (el: SVGGraphicsElement): Pt[] => {
    const b = el.getBBox();
    const m = rootInv().multiply(el.getScreenCTM()!);
    return [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]].map(([x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(m);
      return { x: p.x, y: p.y };
    });
  };
  const boxOf = (els: SVGGraphicsElement[]): Box | null => {
    const pts = els.filter((e) => e.isConnected).flatMap((e) => { try { return cornersOf(e); } catch { return []; } });
    if (!pts.length) return null;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  const parentFromRoot = (el: Element) => {
    const parent = el.parentNode as SVGGraphicsElement;
    return parent.getScreenCTM()!.inverse().multiply(svgRef.current!.getScreenCTM()!);
  };
  const rootLayers = (): SVGGraphicsElement[] => {
    const svg = svgRef.current;
    return svg ? (Array.from(svg.children).filter((c) => !NON_VISUAL.has(c.tagName)) as SVGGraphicsElement[]) : [];
  };
  const bgEl = (): SVGGraphicsElement | undefined => rootLayers().find((c) => isBackground(c, W, H));

  /** O que um clique seleciona: o grupo inteiro; com `deep`, só a peça. */
  const pickTarget = (t: EventTarget | null, deep: boolean): SVGGraphicsElement | null => {
    const svg = svgRef.current;
    let el = t instanceof Element ? t : null;
    if (el?.tagName === "tspan") el = el.closest("text");
    if (!svg || !el || el === svg || !svg.contains(el)) return bgEl() ?? null;
    while (el && el !== svg && !SELECTABLE.has(el.tagName)) el = el.parentElement;
    if (!el || el === svg) return null;
    if (deep) return el as SVGGraphicsElement;
    const inSel = selected.find((s) => s === el || s.contains(el));
    if (inSel) return inSel;
    let top: Element = el;
    while (top.parentNode && top.parentNode !== svg && top.parentNode instanceof Element) top = top.parentNode;
    return (top.tagName === "g" || top.tagName === "a" ? top : el) as SVGGraphicsElement;
  };

  // ── Gestos na arte ──
  const snapTargets = (exclude: SVGGraphicsElement[]) => {
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    for (const l of rootLayers()) {
      if (exclude.some((e) => e === l || e.contains(l) || l.contains(e)) || isBackground(l, W, H) || isHidden(l)) continue;
      const b = boxOf([l]);
      if (!b || b.w >= W * 0.98) continue;
      xs.push(b.x, b.x + b.w / 2, b.x + b.w);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    return { xs, ys };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (editingText) return;
    const vp = viewportRef.current;
    if (spaceDown || e.button === 1) {
      gesture.current = { kind: "pan", start: { x: e.clientX, y: e.clientY }, moved: false, shift: false, scroll: { x: vp?.scrollLeft ?? 0, y: vp?.scrollTop ?? 0 } };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const deep = e.altKey || e.ctrlKey || e.metaKey;
    const el = pickTarget(e.target, deep);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const start = toRootPt(e.clientX, e.clientY);
    if (!el || isBackground(el, W, H)) {
      gesture.current = { kind: "pending-bg", start, moved: false, shift: e.shiftKey, bg: el, additive: e.shiftKey };
      return;
    }
    let sel = selected;
    if (e.shiftKey) sel = selected.includes(el) ? selected.filter((s) => s !== el) : [...selected, el];
    else if (!selected.includes(el)) sel = [el];
    setSelected(sel);
    const movable = sel.filter((s) => !isLocked(s) && !isBackground(s, W, H));
    if (!movable.length || !sel.includes(el)) return;
    gesture.current = {
      kind: "move", start, moved: false, shift: e.shiftKey,
      items: movable.map((m) => ({ el: m, base: m.getAttribute("transform"), parentFromRoot: parentFromRoot(m) })),
      startBox: boxOf(movable) ?? undefined, snapTargets: snapTargets(movable),
    };
  };

  const startHandle = (e: React.PointerEvent, handle: Handle | "rot") => {
    e.stopPropagation();
    const el = single;
    if (!el || isLocked(el)) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const ctm = el.getScreenCTM()!;
    if (handle === "rot") {
      const b = el.getBBox();
      const parentInv = (el.parentNode as SVGGraphicsElement).getScreenCTM()!.inverse();
      const c = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(ctm).matrixTransform(parentInv);
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(parentInv);
      gesture.current = { kind: "rotate", start: { x: e.clientX, y: e.clientY }, moved: false, shift: false, el, baseM: ownMatrix(el), center: { x: c.x, y: c.y }, parentInv, startAngle: Math.atan2(p.y - c.y, p.x - c.x) };
      return;
    }
    const b = el.getBBox();
    const inv = ctm.inverse();
    const hx = handle.includes("w") ? b.x : handle.includes("e") ? b.x + b.width : b.x + b.width / 2;
    const hy = handle.includes("n") ? b.y : handle.includes("s") ? b.y + b.height : b.y + b.height / 2;
    const ax = handle.includes("w") ? b.x + b.width : handle.includes("e") ? b.x : b.x + b.width / 2;
    const ay = handle.includes("n") ? b.y + b.height : handle.includes("s") ? b.y : b.y + b.height / 2;
    const attrs: Record<string, string | null> = {};
    for (const a of ["x", "y", "width", "height"]) attrs[a] = el.getAttribute(a);
    // Grupo esticado pela lateral (estilo Canva): o fundo largo estica; texto, selo e ícones só mudam de lugar.
    let kids: GroupKid[] | undefined;
    if (el.tagName === "g" && handle.length === 1) {
      const horiz = handle === "e" || handle === "w";
      kids = [];
      for (const c of Array.from(el.children)) {
        if (!(c instanceof SVGGraphicsElement) || typeof c.getBBox !== "function") continue;
        let cb: DOMRect;
        try { cb = c.getBBox(); } catch { continue; }
        const m = ownMatrix(c);
        const pts = [[cb.x, cb.y], [cb.x + cb.width, cb.y], [cb.x, cb.y + cb.height], [cb.x + cb.width, cb.y + cb.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
        const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
        const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
        const plain = m.b === 0 && m.c === 0 && m.a === 1 && m.d === 1;
        const big = horiz ? box.w >= b.width * 0.6 : box.h >= b.height * 0.6;
        const stretch = plain && big && (c.tagName === "rect" || c.tagName === "image");
        const ca: Record<string, string | null> = {};
        for (const a of ["x", "y", "width", "height", "preserveAspectRatio"]) ca[a] = c.getAttribute(a);
        kids.push({ el: c, transform: c.getAttribute("transform"), attrs: ca, stretch, box });
      }
    }
    gesture.current = { kind: "resize", start: { x: e.clientX, y: e.clientY }, moved: false, shift: e.shiftKey, el, handle, baseM: ownMatrix(el), inv, bbox: b, anchor: { x: ax, y: ay }, from: { x: hx, y: hy }, attrs, kids };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) {
      if (!editingText && !spaceDown) {
        const t = pickTarget(e.target, e.altKey || e.ctrlKey || e.metaKey);
        const next = t && !isBackground(t, W, H) && !selected.includes(t) ? t : null;
        if (next !== hover) setHover(next);
      }
      return;
    }
    const k = zoom;
    if (g.kind === "pan") {
      const vp = viewportRef.current;
      if (vp && g.scroll) { vp.scrollLeft = g.scroll.x - (e.clientX - g.start.x); vp.scrollTop = g.scroll.y - (e.clientY - g.start.y); }
      return;
    }
    if (g.kind === "pending-bg" || g.kind === "marquee") {
      const p = toRootPt(e.clientX, e.clientY);
      if (g.kind === "pending-bg" && Math.hypot(p.x - g.start.x, p.y - g.start.y) * k < 4) return;
      g.kind = "marquee";
      g.moved = true;
      setMarquee({ x: Math.min(p.x, g.start.x), y: Math.min(p.y, g.start.y), w: Math.abs(p.x - g.start.x), h: Math.abs(p.y - g.start.y) });
      return;
    }
    if (g.kind === "move" && g.items && g.startBox) {
      const p = toRootPt(e.clientX, e.clientY);
      let dx = p.x - g.start.x, dy = p.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) * k < 3) return;
      g.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const thr = 6 / k;
      const b = g.startBox, gs: Guide[] = [];
      if (g.snapTargets && !e.altKey) {
        let best: { d: number; v: number } | null = null;
        for (const edge of [b.x, b.x + b.w / 2, b.x + b.w]) for (const t of g.snapTargets.xs) {
          const d = t - (edge + dx);
          if (Math.abs(d) < thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, v: t };
        }
        if (best) { dx += best.d; gs.push({ x: best.v }); }
        let bestY: { d: number; v: number } | null = null;
        for (const edge of [b.y, b.y + b.h / 2, b.y + b.h]) for (const t of g.snapTargets.ys) {
          const d = t - (edge + dy);
          if (Math.abs(d) < thr && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, v: t };
        }
        if (bestY) { dy += bestY.d; gs.push({ y: bestY.v }); }
      }
      setGuides(gs);
      for (const it of g.items) {
        const o = new DOMPoint(0, 0).matrixTransform(it.parentFromRoot), q = new DOMPoint(dx, dy).matrixTransform(it.parentFromRoot);
        if (it.base) it.el.setAttribute("transform", it.base); else it.el.removeAttribute("transform");
        setMatrix(it.el, new DOMMatrix().translate(q.x - o.x, q.y - o.y).multiply(ownMatrix(it.el)));
      }
      bump();
      return;
    }
    if (g.kind === "resize" && g.el && g.inv && g.bbox && g.anchor && g.from && g.baseM && g.handle) {
      g.moved = true;
      const lp = new DOMPoint(e.clientX, e.clientY).matrixTransform(g.inv);
      const a = g.anchor, v0 = { x: g.from.x - a.x, y: g.from.y - a.y }, v = { x: lp.x - a.x, y: lp.y - a.y };
      const corner = g.handle.length === 2;
      let sx = 1, sy = 1;
      if (corner) { const s = (v.x * v0.x + v.y * v0.y) / (v0.x * v0.x + v0.y * v0.y || 1); sx = sy = Math.max(0.03, s); }
      else if (g.handle === "e" || g.handle === "w") sx = Math.max(0.03, v0.x ? v.x / v0.x : 1);
      else sy = Math.max(0.03, v0.y ? v.y / v0.y : 1);
      const el = g.el, b = g.bbox;
      // Retângulo e imagem esticam pelos atributos (cantos e recorte ficam certos); o resto, pela transformação.
      if (!corner && g.kids) {
        for (const k of g.kids) {
          if (k.transform === null) k.el.removeAttribute("transform"); else k.el.setAttribute("transform", k.transform);
          for (const [n, val] of Object.entries(k.attrs)) if (val === null) k.el.removeAttribute(n); else k.el.setAttribute(n, val);
          const bx = k.box;
          if (k.stretch) {
            const m = ownMatrix(k.el);
            k.el.setAttribute("x", String(r4(a.x + (bx.x - a.x) * sx - m.e)));
            k.el.setAttribute("y", String(r4(a.y + (bx.y - a.y) * sy - m.f)));
            k.el.setAttribute("width", String(r4(bx.w * sx)));
            k.el.setAttribute("height", String(r4(bx.h * sy)));
            if (k.el.tagName === "image") k.el.setAttribute("preserveAspectRatio", "xMidYMid slice");
          } else {
            const cx = bx.x + bx.w / 2, cy = bx.y + bx.h / 2;
            const dx = (cx - a.x) * (sx - 1), dy = (cy - a.y) * (sy - 1);
            if (dx || dy) setMatrix(k.el, new DOMMatrix().translate(dx, dy).multiply(ownMatrix(k.el)));
          }
        }
      } else if (!corner && (el.tagName === "rect" || el.tagName === "image")) {
        el.setAttribute("x", String(r4(a.x + (b.x - a.x) * sx)));
        el.setAttribute("y", String(r4(a.y + (b.y - a.y) * sy)));
        el.setAttribute("width", String(r4(b.width * sx)));
        el.setAttribute("height", String(r4(b.height * sy)));
        if (el.tagName === "image") el.setAttribute("preserveAspectRatio", "xMidYMid slice");
      } else {
        for (const [n, val] of Object.entries(g.attrs ?? {})) if (val !== null) el.setAttribute(n, val);
        setMatrix(el, g.baseM.multiply(new DOMMatrix().translate(a.x, a.y).scale(sx, sy).translate(-a.x, -a.y)));
      }
      bump();
      return;
    }
    if (g.kind === "rotate" && g.el && g.center && g.parentInv && g.baseM && g.startAngle !== undefined) {
      g.moved = true;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(g.parentInv);
      let deg = ((Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.startAngle) * 180) / Math.PI;
      const total = ((Math.atan2(g.baseM.b, g.baseM.a) * 180) / Math.PI + deg + 360) % 360;
      if (e.shiftKey) deg += Math.round(total / 15) * 15 - total;
      else for (const t of [0, 90, 180, 270, 360]) if (Math.abs(total - t) < 3) deg += t - total;
      const c = g.center;
      setMatrix(g.el, new DOMMatrix().translate(c.x, c.y).rotate(deg).translate(-c.x, -c.y).multiply(g.baseM));
      setAngleTip(`${Math.round((((Math.atan2(ownMatrix(g.el).b, ownMatrix(g.el).a) * 180) / Math.PI) + 360) % 360)}°`);
      bump();
    }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    setGuides([]);
    setAngleTip(null);
    if (!g) return;
    if (g.kind === "pending-bg") { setSelected(g.additive ? selected : g.bg ? [g.bg] : []); return; }
    if (g.kind === "marquee") {
      const m = marquee;
      setMarquee(null);
      if (!m || m.w < 2 || m.h < 2) return;
      const inside = rootLayers().filter((l) => {
        if (isBackground(l, W, H) || isHidden(l) || isLocked(l)) return false;
        const b = boxOf([l]);
        return !!b && b.x >= m.x && b.y >= m.y && b.x + b.w <= m.x + m.w && b.y + b.h <= m.y + m.h;
      });
      setSelected(g.additive ? [...new Set([...selected, ...inside])] : inside);
      return;
    }
    if (g.moved && g.kind !== "pan") commit();
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const el = pickTarget(document.elementFromPoint(e.clientX, e.clientY), true);
    if (!el) return;
    if (el.tagName === "text" && !isLocked(el)) { setSelected([el]); setEditingText(el as unknown as SVGTextElement); return; }
    setSelected([el]);
  };

  // ── Ações ──
  const editable = () => selected.filter((s) => !isBackground(s, W, H) && !isLocked(s));
  const moveBy = (dx: number, dy: number) => {
    const els = editable();
    if (!els.length) return;
    for (const el of els) {
      const m = parentFromRoot(el);
      const o = new DOMPoint(0, 0).matrixTransform(m), q = new DOMPoint(dx, dy).matrixTransform(m);
      setMatrix(el, new DOMMatrix().translate(q.x - o.x, q.y - o.y).multiply(ownMatrix(el)));
    }
    commit();
  };
  const scaleBy = (factor: number) => {
    const el = single;
    if (!el || isLocked(el) || isBackground(el, W, H)) return;
    const b = el.getBBox();
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    setMatrix(el, ownMatrix(el).multiply(new DOMMatrix().translate(c.x, c.y).scale(factor).translate(-c.x, -c.y)));
    commit();
  };
  const transformLocal = (fn: (m: DOMMatrix, c: Pt) => DOMMatrix) => {
    for (const el of editable()) {
      const b = el.getBBox();
      setMatrix(el, fn(ownMatrix(el), { x: b.x + b.width / 2, y: b.y + b.height / 2 }));
    }
    commit();
  };
  const flip = (axis: "h" | "v") => transformLocal((m, c) => m.multiply(new DOMMatrix().translate(c.x, c.y).scale(axis === "h" ? -1 : 1, axis === "v" ? -1 : 1).translate(-c.x, -c.y)));
  const rotateBy = (deg: number) => transformLocal((m, c) => m.multiply(new DOMMatrix().translate(c.x, c.y).rotate(deg).translate(-c.x, -c.y)));
  const setRotation = (deg: number) => {
    const el = single;
    if (!el) return;
    const cur = (Math.atan2(ownMatrix(el).b, ownMatrix(el).a) * 180) / Math.PI;
    rotateBy(deg - cur);
  };
  const align = (where: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => {
    const els = editable();
    if (!els.length) return;
    // Um elemento alinha com a página; vários alinham entre si.
    const ref: Box = els.length === 1 ? { x: 0, y: 0, w: W, h: H } : boxOf(els)!;
    for (const el of els) {
      const b = boxOf([el]);
      if (!b) continue;
      const dx = where === "left" ? ref.x - b.x : where === "hcenter" ? ref.x + ref.w / 2 - (b.x + b.w / 2) : where === "right" ? ref.x + ref.w - (b.x + b.w) : 0;
      const dy = where === "top" ? ref.y - b.y : where === "vcenter" ? ref.y + ref.h / 2 - (b.y + b.h / 2) : where === "bottom" ? ref.y + ref.h - (b.y + b.h) : 0;
      const m = parentFromRoot(el);
      const o = new DOMPoint(0, 0).matrixTransform(m), q = new DOMPoint(dx, dy).matrixTransform(m);
      setMatrix(el, new DOMMatrix().translate(q.x - o.x, q.y - o.y).multiply(ownMatrix(el)));
    }
    commit();
  };
  const remove = () => {
    const els = editable();
    if (!els.length) return;
    els.forEach((el) => el.remove());
    setSelected([]);
    commit();
  };
  const cloneTagged = (el: Element) => {
    const c = el.cloneNode(true) as SVGGraphicsElement;
    c.removeAttribute("data-eid");
    c.querySelectorAll("[data-eid]").forEach((n) => n.removeAttribute("data-eid"));
    tag(c);
    c.querySelectorAll("*").forEach(tag);
    return c;
  };
  const duplicate = () => {
    const els = editable();
    if (!els.length) return;
    const out = els.map((el) => {
      const c = cloneTagged(el);
      el.after(c);
      setMatrix(c, new DOMMatrix().translate(24, 24).multiply(ownMatrix(c)));
      return c;
    });
    setSelected(out);
    commit();
  };
  const copy = () => { clipboard.current = editable().map((el) => el.outerHTML); if (clipboard.current.length) toast.success("Copiado"); };
  const paste = () => {
    const svg = svgRef.current;
    if (!svg || !clipboard.current.length) return false;
    const out: SVGGraphicsElement[] = [];
    for (const html of clipboard.current) {
      const doc = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS}">${html}</svg>`, "image/svg+xml");
      const node = doc.documentElement.firstElementChild;
      if (!node) continue;
      sanitize(doc.documentElement);
      const c = cloneTagged(document.importNode(node, true));
      svg.appendChild(c);
      setMatrix(c, new DOMMatrix().translate(24, 24).multiply(ownMatrix(c)));
      out.push(c);
    }
    setSelected(out);
    commit();
    return true;
  };
  const toFront = () => { for (const el of editable()) el.parentNode?.appendChild(el); commit(); };
  const toBack = () => {
    for (const el of editable().reverse()) {
      const parent = el.parentNode as Element;
      const first = Array.from(parent.children).find((c) => c !== el && !isBackground(c, W, H) && !NON_VISUAL.has(c.tagName));
      if (first) parent.insertBefore(el, first);
    }
    commit();
  };
  const forward = () => { for (const el of editable().reverse()) { const n = el.nextElementSibling; if (n) n.after(el); } commit(); };
  const backward = () => {
    for (const el of editable()) {
      const p = el.previousElementSibling;
      if (p && !isBackground(p, W, H) && !NON_VISUAL.has(p.tagName)) p.before(el);
    }
    commit();
  };
  const group = () => {
    const els = editable().filter((e) => e.parentNode === svgRef.current);
    if (els.length < 2) return;
    const order = rootLayers();
    els.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const g = document.createElementNS(SVG_NS, "g") as SVGGraphicsElement;
    tag(g);
    els[els.length - 1].after(g);
    els.forEach((el) => g.appendChild(el));
    setSelected([g]);
    commit();
  };
  const ungroup = () => {
    const g = single;
    if (!g || g.tagName !== "g" || isLocked(g)) return;
    const gm = ownMatrix(g);
    const kids = Array.from(g.children) as SVGGraphicsElement[];
    for (const k of kids) {
      if (!NON_VISUAL.has(k.tagName) && !gm.isIdentity) setMatrix(k, gm.multiply(ownMatrix(k)));
      // Atributos herdados do grupo (cor, fonte, opacidade) passam para os filhos.
      for (const a of ["fill", "stroke", "font-family", "font-size", "font-weight", "text-anchor", "filter"]) {
        const v = g.getAttribute(a);
        if (v && !k.getAttribute(a)) k.setAttribute(a, v);
      }
      const op = num(g.getAttribute("opacity"), 1);
      if (op < 1) k.setAttribute("opacity", String(r4(op * num(k.getAttribute("opacity"), 1))));
      g.before(k);
    }
    g.remove();
    setSelected(kids.filter((k) => !NON_VISUAL.has(k.tagName)));
    commit();
  };
  const toggleLock = (el: Element) => { if (el.hasAttribute("data-locked")) el.removeAttribute("data-locked"); else el.setAttribute("data-locked", "1"); commit(); };
  const toggleHidden = (el: Element) => { if (isHidden(el)) { el.removeAttribute("visibility"); el.removeAttribute("display"); } else el.setAttribute("visibility", "hidden"); commit(); };
  const setAttr = (el: Element, name: string, value: string | null, record = true) => {
    if (value === null || value === "") el.removeAttribute(name); else el.setAttribute(name, value);
    if (record) commit(); else bump();
  };
  const ensureShadowFilter = () => {
    const svg = svgRef.current!;
    if (svg.querySelector(`#${SHADOW_ID}`)) return;
    let defs = svg.querySelector(":scope > defs");
    if (!defs) { defs = document.createElementNS(SVG_NS, "defs"); svg.prepend(defs); }
    const f = document.createElementNS(SVG_NS, "filter");
    f.setAttribute("id", SHADOW_ID);
    f.setAttribute("x", "-20%"); f.setAttribute("y", "-20%"); f.setAttribute("width", "140%"); f.setAttribute("height", "150%");
    const d = document.createElementNS(SVG_NS, "feDropShadow");
    Object.entries({ dx: "0", dy: "14", stdDeviation: "14", "flood-color": "#2E0A63", "flood-opacity": ".3" }).forEach(([k, v]) => d.setAttribute(k, v));
    f.appendChild(d);
    defs.appendChild(f);
  };
  const toggleShadow = () => {
    const els = editable();
    if (!els.length) return;
    const on = els.every((e) => e.getAttribute("filter") === `url(#${SHADOW_ID})`);
    if (!on) ensureShadowFilter();
    els.forEach((e) => (on ? e.removeAttribute("filter") : e.setAttribute("filter", `url(#${SHADOW_ID})`)));
    commit();
  };

  // ── Adicionar ──
  const insert = (el: SVGGraphicsElement) => {
    const svg = svgRef.current;
    if (!svg) return;
    tag(el);
    el.querySelectorAll("*").forEach(tag);
    svg.appendChild(el);
    setSelected([el]);
    commit();
  };
  const mk = (name: string, attrs: Record<string, string | number>) => {
    const el = document.createElementNS(SVG_NS, name) as SVGGraphicsElement;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  };
  const addText = (preset: "titulo" | "subtitulo" | "corpo" | "destaque") => {
    const cfg = {
      titulo: { family: "Bebas Neue", size: 120, weight: null, fill: "#3d0b80", text: "SEU TÍTULO AQUI" },
      subtitulo: { family: "Montserrat", size: 56, weight: "800", fill: "#3d0b80", text: "Seu subtítulo aqui" },
      corpo: { family: "Montserrat", size: 34, weight: "500", fill: "#3d0b80", text: "Texto de apoio da arte" },
      destaque: { family: "Bebas Neue", size: 150, weight: null, fill: "#ff7300", text: "ATÉ 35%*" },
    }[preset];
    const t = mk("text", { x: W / 2, y: H / 2, "font-family": cfg.family, "font-size": cfg.size, fill: cfg.fill, "text-anchor": "middle" });
    if (cfg.weight) t.setAttribute("font-weight", cfg.weight);
    t.textContent = cfg.text;
    insert(t);
    setEditingText(t as unknown as SVGTextElement);
  };
  const addShape = (kind: "rect" | "card" | "circle" | "line" | "triangle" | "star" | "pill" | "button") => {
    const cx = W / 2, cy = H / 2;
    if (kind === "rect") return insert(mk("rect", { x: cx - 200, y: cy - 120, width: 400, height: 240, fill: "#7c00ae" }));
    if (kind === "card") { ensureShadowFilter(); return insert(mk("rect", { x: cx - 420, y: cy - 220, width: 840, height: 440, rx: 52, fill: "#3d0b80", filter: `url(#${SHADOW_ID})` })); }
    if (kind === "circle") return insert(mk("circle", { cx, cy, r: 140, fill: "#ff7300" }));
    if (kind === "line") return insert(mk("line", { x1: cx - 250, y1: cy, x2: cx + 250, y2: cy, stroke: "#3d0b80", "stroke-width": 8, "stroke-linecap": "round" }));
    if (kind === "triangle") return insert(mk("polygon", { points: `${cx},${cy - 150} ${cx + 170},${cy + 130} ${cx - 170},${cy + 130}`, fill: "#7c00ae" }));
    if (kind === "star") {
      const pts = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 70 : 160, a = (Math.PI / 5) * i - Math.PI / 2; return `${r4(cx + r * Math.cos(a))},${r4(cy + r * Math.sin(a))}`; }).join(" ");
      return insert(mk("polygon", { points: pts, fill: "#ff7300" }));
    }
    if (kind === "pill") {
      const g = mk("g", {});
      g.appendChild(mk("rect", { x: cx - 180, y: cy - 29, width: 360, height: 58, rx: 8, fill: "#7c00ae" }));
      const t = mk("text", { x: cx, y: cy + 13, "font-family": "Montserrat", "font-size": 34, "font-weight": "800", fill: "#FFFFFF", "text-anchor": "middle" });
      t.textContent = "destaque";
      g.appendChild(t);
      return insert(g);
    }
    // Botão de CTA: só o texto, sem seta (padrão da equipe desde 07/12/2026).
    ensureShadowFilter();
    const g = mk("g", {});
    const defs = svgRef.current!.querySelector(":scope > defs")!;
    if (!svgRef.current!.querySelector("#studio-laranja")) {
      const lg = mk("linearGradient", { id: "studio-laranja", x1: 0, y1: 0, x2: 1, y2: 1 });
      lg.appendChild(mk("stop", { offset: 0, "stop-color": "#ffa040" }));
      lg.appendChild(mk("stop", { offset: 1, "stop-color": "#ff5a00" }));
      defs.appendChild(lg);
    }
    g.appendChild(mk("rect", { x: cx - 310, y: cy - 48, width: 620, height: 96, rx: 48, fill: "url(#studio-laranja)", filter: `url(#${SHADOW_ID})` }));
    const t = mk("text", { x: cx, y: cy + 13, "font-family": "Montserrat", "font-size": 36, "font-weight": "900", fill: "#FFFFFF", "text-anchor": "middle" });
    t.textContent = "COMENTE QUERO";
    g.appendChild(t);
    insert(g);
  };
  const addAsset = (a: Asset) => {
    let attrs: Record<string, number>;
    if (a.group === "Fundos") {
      const el = mk("image", { x: 0, y: 0, width: W, height: H, preserveAspectRatio: "xMidYMid slice" });
      setImageHref(el, a.href);
      el.setAttribute("data-name", a.label);
      const svg = svgRef.current!;
      tag(el);
      const bg = bgEl();
      if (bg) bg.after(el); else { const first = rootLayers()[0]; if (first) first.before(el); else svg.appendChild(el); }
      setSelected([el]);
      commit();
      return;
    }
    if (a.group === "Ane") {
      // A Ane entra encostada no pé e na borda direita da arte: o corte dos braços fica fora do quadro (regra da alle-design).
      const height = Math.round(H * 0.53), width = Math.round((height * a.w) / a.h);
      attrs = { x: W - width, y: H - height, width, height };
    } else {
      const width = a.group === "Logos" ? 340 : a.group === "Raios" ? 160 : 220;
      const height = Math.round((width * a.h) / a.w);
      attrs = { x: Math.round(W / 2 - width / 2), y: Math.round(H / 2 - height / 2), width, height };
    }
    const el = mk("image", attrs);
    setImageHref(el, a.href);
    insert(el);
  };

  const uploadImage = async (file: File, replace?: Element) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast.error("Use uma imagem PNG, JPG ou WEBP."); return; }
    const res = await fetch("/api/upload-media", { method: "POST", headers: { "Content-Type": file.type }, body: file, credentials: "include" });
    const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !json.url) { toast.error(json.error ?? "Falha ao enviar a imagem."); return; }
    const dims = await new Promise<{ w: number; h: number }>((ok) => {
      const img = new Image();
      img.onload = () => ok({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => ok({ w: 1, h: 1 });
      img.src = URL.createObjectURL(file);
    });
    setUploads((u) => [{ url: json.url!, ...dims }, ...u]);
    if (replace) {
      setImageHref(replace, json.url);
      replace.setAttribute("preserveAspectRatio", "xMidYMid slice");
      commit();
      return;
    }
    placeUpload(json.url, dims);
  };
  const placeUpload = (url: string, dims: { w: number; h: number }) => {
    const width = Math.min(700, W - 160), height = Math.round((width * dims.h) / dims.w);
    const el = mk("image", { x: Math.round(W / 2 - width / 2), y: Math.round(H / 2 - height / 2), width, height, preserveAspectRatio: "xMidYMid meet" });
    setImageHref(el, url);
    insert(el);
  };

  // ── Texto na arte ──
  const applyText = (el: SVGTextElement, value: string) => {
    const lines = value.replace(/\r/g, "").split("\n");
    const runs = Array.from(el.children).filter((c) => c.tagName === "tspan") as SVGTSpanElement[];
    const fs = num(el.getAttribute("font-size") ?? runs[0]?.getAttribute("font-size"), 40);
    const isLine = (r: Element) => r.hasAttribute("x") || r.hasAttribute("y") || r.hasAttribute("dy");
    if (!runs.length) {
      if (lines.length === 1) { el.textContent = lines[0]; return; }
      el.textContent = "";
      lines.forEach((l, i) => {
        const t = mk("tspan", { x: el.getAttribute("x") ?? 0 });
        if (i) t.setAttribute("dy", String(Math.round(fs * 1.15)));
        t.textContent = l;
        tag(t);
        el.appendChild(t);
      });
      return;
    }
    if (runs.every(isLine) || lines.length > 1) {
      const lineRuns = runs.every(isLine) ? runs : (() => {
        // Texto em trechos (ex.: palavra laranja): vira uma linha por parágrafo, mantendo o estilo do 1º trecho.
        const head = runs[0];
        runs.slice(1).forEach((r) => r.remove());
        head.setAttribute("x", el.getAttribute("x") ?? "0");
        return [head];
      })();
      lines.forEach((l, i) => {
        let r = lineRuns[i];
        if (!r) {
          const last = lineRuns[lineRuns.length - 1];
          r = last.cloneNode(false) as SVGTSpanElement;
          r.removeAttribute("y");
          r.removeAttribute("data-eid");
          r.setAttribute("dy", last.getAttribute("dy") && i > 1 ? last.getAttribute("dy")! : String(Math.round(fs * 1.15)));
          tag(r);
          last.after(r);
          lineRuns.push(r);
        }
        r.textContent = l;
      });
      for (let i = lineRuns.length - 1; i >= lines.length; i--) {
        if (i === 0) break;
        lineRuns[i].remove();
      }
      return;
    }
    // Uma linha só em trechos: se o número de palavras bate, mantém as cores de cada trecho.
    const words = lines[0].split(/\s+/).filter(Boolean);
    const counts = runs.map((r) => (r.textContent ?? "").split(/\s+/).filter(Boolean).length);
    if (counts.reduce((a, b) => a + b, 0) === words.length) {
      let k = 0;
      runs.forEach((r, i) => { r.textContent = (i ? " " : "") + words.slice(k, k + counts[i]).join(" "); k += counts[i]; });
    } else {
      runs[0].textContent = lines[0];
      runs.slice(1).forEach((r) => r.remove());
    }
  };
  const textValue = (el: SVGTextElement) => {
    const runs = Array.from(el.children).filter((c) => c.tagName === "tspan");
    const isLine = (r: Element) => r.hasAttribute("x") || r.hasAttribute("y") || r.hasAttribute("dy");
    if (runs.length > 1 && runs.every(isLine)) return runs.map((r) => r.textContent ?? "").join("\n");
    return el.textContent ?? "";
  };

  // ── Teclado e colar ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      if (e.code === "Space" && !typing) { if (!spaceDown) setSpaceDown(true); e.preventDefault(); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); onSave(); return; }
      if (typing) return;
      const key = e.key.toLowerCase();
      if (mod && key === "z") { e.preventDefault(); restore(history.current.pos + (e.shiftKey ? 1 : -1)); return; }
      if (mod && key === "y") { e.preventDefault(); restore(history.current.pos + 1); return; }
      if (mod && (key === "=" || key === "+")) { e.preventDefault(); zoomBy(1.2); return; }
      if (mod && key === "-") { e.preventDefault(); zoomBy(1 / 1.2); return; }
      if (mod && key === "0") { e.preventDefault(); fit(); return; }
      if (mod && key === "a") { e.preventDefault(); setSelected(rootLayers().filter((l) => !isBackground(l, W, H) && !isLocked(l) && !isHidden(l))); return; }
      if (mod && key === "c") { copy(); return; }
      if (mod && key === "x") { copy(); remove(); return; }
      if (mod && key === "d") { e.preventDefault(); duplicate(); return; }
      if (mod && key === "g") { e.preventDefault(); if (e.shiftKey) ungroup(); else group(); return; }
      if (mod && key === "]") { e.preventDefault(); if (e.shiftKey) toFront(); else forward(); return; }
      if (mod && key === "[") { e.preventDefault(); if (e.shiftKey) toBack(); else backward(); return; }
      if (!selected.length) return;
      const step = e.shiftKey ? 10 : 1;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key]) { e.preventDefault(); moveBy(...moves[e.key]); return; }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(); return; }
      if (e.key === "Escape") { setSelected([]); return; }
      if (e.key === "Enter" && single?.tagName === "text") { e.preventDefault(); setEditingText(single as unknown as SVGTextElement); }
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.code === "Space") setSpaceDown(false); };
    const onPaste = (e: ClipboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      if (typing) return;
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) { e.preventDefault(); uploadImage(file); return; }
      if (paste()) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); window.removeEventListener("paste", onPaste); };
  });

  // ── Salvar / baixar ──
  const serialize = () => {
    const svg = svgRef.current;
    if (!svg) return null;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.removeAttribute("style");
    clone.querySelectorAll("[data-src]").forEach((im) => { im.setAttribute("href", im.getAttribute("data-src")!); im.removeAttribute("data-src"); });
    clone.querySelectorAll("[data-eid]").forEach((n) => n.removeAttribute("data-eid"));
    clone.removeAttribute("data-eid");
    if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", SVG_NS);
    return new XMLSerializer().serializeToString(clone);
  };
  const finish = (message: string) => {
    toast.success(message);
    if (!adapter) utils.agents.artSource.invalidate(query);
    onSaved();
    onClose();
  };
  function onSave() {
    const svg = serialize();
    if (!svg || saving) return;
    if (adapter) { adapter.save(svg).then(() => finish("Arte salva"), (e: Error) => toast.error(e.message)); return; }
    saveRemote.mutate({ ...query, svg }, { onSuccess: () => finish("Arte salva"), onError: (e) => toast.error(e.message) });
  }
  const undoSaved = () => {
    if (adapter?.undo) { adapter.undo.run().then(() => finish("Voltou para a versão anterior"), (e: Error) => toast.error(e.message)); return; }
    undoRemote.mutate(query, { onSuccess: () => finish("Voltou para a versão anterior"), onError: (e) => toast.error(e.message) });
  };
  const download = () => {
    const svg = serialize();
    if (!svg) return;
    preview.mutate({ svg }, {
      onSuccess: ({ dataUrl }) => {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = `${(adapter?.title ?? "arte-alle").toLowerCase().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "arte-alle"}.png`;
        a.click();
      },
      onError: (e) => toast.error(e.message),
    });
  };
  const close = () => {
    if (dirty && !window.confirm("Sair sem salvar as alterações?")) return;
    onClose();
  };

  // ── Arrastar arquivo para a arte ──
  const onDropFile = (e: React.DragEvent) => {
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
    const href = e.dataTransfer.getData("text/x-alle-asset");
    if (!file && !href) return;
    e.preventDefault();
    if (file) { uploadImage(file); return; }
    const a = BRAND_IMAGES.find((b) => b.href === href);
    if (a) addAsset(a);
  };

  // ── Desenho da seleção ──
  const overlay = useMemo(() => {
    const svg = svgRef.current;
    if (!svg || !svg.isConnected) return null;
    const live = selected.filter((s) => s.isConnected);
    const polys = live.map((s) => { try { return cornersOf(s); } catch { return null; } }).filter((x): x is Pt[] => !!x);
    let hoverPoly: Pt[] | null = null;
    if (hover && hover.isConnected) { try { hoverPoly = cornersOf(hover); } catch { hoverPoly = null; } }
    const multiBox = live.length > 1 ? boxOf(live) : null;
    return { polys, hoverPoly, multiBox };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, hover, version, zoom]);

  const h = history.current;
  const u = 1 / zoom; // 1 px de tela em unidades da arte
  const handlePts = (p: Pt[]): Array<[Handle, Pt]> => {
    const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    return [["nw", p[0]], ["n", mid(p[0], p[1])], ["ne", p[1]], ["e", mid(p[1], p[2])], ["se", p[2]], ["s", mid(p[2], p[3])], ["sw", p[3]], ["w", mid(p[3], p[0])]];
  };
  const showHandles = single && !isBackground(single, W, H) && !isLocked(single) && !editingText && overlay?.polys[0];
  const edgeOk = single ? !["text", "use"].includes(single.tagName) : false;
  const cursorFor = (hd: Handle) => ({ n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize", nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize" })[hd];

  // Editor de texto em cima da arte.
  const textBox = editingText && editingText.isConnected ? boxOf([editingText as unknown as SVGGraphicsElement]) : null;
  const textStyle = (() => {
    if (!editingText) return null;
    const cs = getComputedStyle(editingText);
    const scale = Math.hypot(...((): [number, number] => { const m = rootInv().multiply(editingText.getScreenCTM()!); return [m.a, m.b]; })());
    const fs = num(editingText.getAttribute("font-size") ?? editingText.querySelector("tspan")?.getAttribute("font-size"), 40) * scale * zoom;
    return { fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, fontSize: fs, color: toHex(editingText.getAttribute("fill") ?? editingText.querySelector("tspan")?.getAttribute("fill") ?? "#000"), align: (editingText.getAttribute("text-anchor") === "middle" ? "center" : editingText.getAttribute("text-anchor") === "end" ? "right" : "left") as "left" | "center" | "right" };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })();
  useEffect(() => {
    if (!editingText) return;
    // Esconde o texto original enquanto a caixa de edição está por cima (só na tela; não vai para o SVG salvo).
    editingText.style.opacity = "0";
    return () => { editingText.style.opacity = ""; if (!editingText.getAttribute("style")) editingText.removeAttribute("style"); };
  }, [editingText]);
  const finishText = (value: string | null) => {
    const el = editingText;
    setEditingText(null);
    if (!el || value === null) { bump(); return; }
    if (value !== textValue(el)) { applyText(el, value); commit(); } else bump();
  };

  const loading = source.isLoading;
  const missing = !loading && (!source.data?.svg || !!error);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-background text-foreground">
      <style>{FONT_FACES}</style>
      {/* Barra de cima */}
      <header className="flex flex-wrap items-center gap-1.5 border-b bg-gradient-to-r from-[#3d0b80] to-[#7c00ae] px-3 py-2 text-white">
        <p className="mr-2 flex items-center gap-1.5 font-semibold"><Sparkles className="h-4 w-4 text-[#ffa040]" />{adapter?.title ?? "Estúdio de arte"}</p>
        <Button variant="ghost" size="sm" className="text-white hover:bg-white/15 hover:text-white" disabled={h.pos <= 0} onClick={() => restore(h.pos - 1)} title="Desfazer (Ctrl+Z)"><Undo2 className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" className="text-white hover:bg-white/15 hover:text-white" disabled={h.pos >= h.stack.length - 1} onClick={() => restore(h.pos + 1)} title="Refazer (Ctrl+Shift+Z)"><Redo2 className="h-4 w-4" /></Button>
        <span className="mx-1 h-5 w-px bg-white/30" />
        <Button variant="ghost" size="sm" className="text-white hover:bg-white/15 hover:text-white" onClick={() => zoomBy(1 / 1.2)} title="Diminuir zoom (Ctrl −)"><ZoomOut className="h-4 w-4" /></Button>
        <button className="min-w-14 rounded px-1 text-sm tabular-nums hover:bg-white/15" onClick={fit} title="Ajustar à tela (Ctrl+0)">{Math.round(zoom * 100)}%</button>
        <Button variant="ghost" size="sm" className="text-white hover:bg-white/15 hover:text-white" onClick={() => zoomBy(1.2)} title="Aumentar zoom (Ctrl +)"><ZoomIn className="h-4 w-4" /></Button>
        <Button variant="ghost" size="sm" className="text-white hover:bg-white/15 hover:text-white" onClick={() => { setZoom(1); }} title="Tamanho real (100%)"><Maximize className="h-4 w-4" /></Button>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {source.data?.canUndo && !dirty && (
            <Button variant="ghost" size="sm" className="gap-1.5 text-white hover:bg-white/15 hover:text-white" disabled={undoRemote.isPending} onClick={undoSaved}>
              <Undo2 className="h-3.5 w-3.5" />{adapter?.undo?.label ?? "Voltar à versão salva anterior"}
            </Button>
          )}
          <Button variant="ghost" size="sm" className="gap-1.5 text-white hover:bg-white/15 hover:text-white" disabled={preview.isPending || missing} onClick={download}>
            {preview.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}Baixar PNG
          </Button>
          <Button variant="secondary" size="sm" onClick={close} disabled={saving}><X className="mr-1 h-3.5 w-3.5" />Cancelar</Button>
          <Button size="sm" className="bg-[#ff7300] text-white hover:bg-[#ff5a00]" onClick={onSave} disabled={saving || !dirty}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar arte</Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Trilho da esquerda */}
        <nav className="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/30 p-1.5 md:w-[72px] md:flex-col md:border-b-0 md:border-r">
          {([
            ["elementos", Shapes, "Elementos"], ["texto", Type, "Texto"], ["formas", Square, "Formas"], ["fundos", PaintBucket, "Fundos"], ["uploads", Upload, "Uploads"],
          ] as const).map(([id, Icon, label]) => (
            <button key={id} onClick={() => setLeftTab(leftTab === id ? null : id)}
              className={cn("flex min-w-16 flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground", leftTab === id && "bg-[#7c00ae]/10 text-[#7c00ae]")}>
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}
        </nav>
        {leftTab && (
          <aside className="max-h-[38vh] w-full shrink-0 overflow-y-auto border-b p-3 md:max-h-none md:w-72 md:border-b-0 md:border-r">
            <LeftPanel tab={leftTab} onAsset={addAsset} onText={addText} onShape={addShape} uploads={uploads} onUpload={(f) => uploadImage(f)} onPlaceUpload={placeUpload}
              bg={bgEl() ?? null} onBgColor={(c) => {
                const bg = bgEl();
                if (bg) setAttr(bg, "fill", c);
                else { const r = mk("rect", { x: 0, y: 0, width: W, height: H, fill: c }); tag(r); const first = rootLayers()[0]; if (first) first.before(r); else svgRef.current?.appendChild(r); commit(); }
              }} />
          </aside>
        )}

        {/* Área da arte */}
        <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={viewportRef}
          className={cn("relative min-h-0 flex-1 overflow-auto bg-[#ebe7f0] dark:bg-muted/40", spaceDown && "cursor-grab")}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDropFile}
          onPointerDown={(e) => { if (!(e.target as Element).closest("[data-canvas]")) setSelected([]); }}
        >
          {loading && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Abrindo a arte…</p>}
          {missing && <p className="absolute left-1/2 top-1/2 max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg bg-background p-4 text-sm text-muted-foreground">{error ?? adapter?.emptyMessage ?? "Esta arte foi feita antes da edição existir e o desenho dela não ficou guardado. Peça o ajuste ao agente ou gere de novo."}</p>}
          <div className="flex min-h-full min-w-full items-center justify-center p-8" style={{ width: W * zoom + 64, height: H * zoom + 64 }}>
            <div
              data-canvas
              className={cn("relative shrink-0 touch-none bg-white shadow-xl", missing && "hidden")}
              style={{ width: W * zoom, height: H * zoom }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={() => setHover(null)}
              onDoubleClick={onDoubleClick}
            >
              <div ref={hostRef} className="h-full w-full" />
              {overlay && (
                <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${W} ${H}`}>
                  {guides.map((g, i) => g.x !== undefined
                    ? <line key={i} x1={g.x} y1={0} x2={g.x} y2={H} stroke="#ff2d87" strokeWidth={u} strokeDasharray={`${4 * u} ${3 * u}`} />
                    : <line key={i} x1={0} y1={g.y} x2={W} y2={g.y} stroke="#ff2d87" strokeWidth={u} strokeDasharray={`${4 * u} ${3 * u}`} />)}
                  {overlay.hoverPoly && <polygon points={overlay.hoverPoly.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#8b5cf6" strokeWidth={1.5 * u} />}
                  {overlay.polys.map((p, i) => <polygon key={i} points={p.map((q) => `${q.x},${q.y}`).join(" ")} fill="none" stroke="#7c3aed" strokeWidth={2 * u} />)}
                  {overlay.multiBox && <rect x={overlay.multiBox.x} y={overlay.multiBox.y} width={overlay.multiBox.w} height={overlay.multiBox.h} fill="none" stroke="#7c3aed" strokeWidth={u} strokeDasharray={`${5 * u} ${4 * u}`} />}
                  {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="#7c3aed22" stroke="#7c3aed" strokeWidth={u} />}
                  {showHandles && overlay.polys[0] && (() => {
                    const p = overlay.polys[0];
                    const top = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
                    const center = { x: (p[0].x + p[2].x) / 2, y: (p[0].y + p[2].y) / 2 };
                    const len = Math.hypot(top.x - center.x, top.y - center.y) || 1;
                    const rot = { x: top.x + ((top.x - center.x) / len) * 34 * u, y: top.y + ((top.y - center.y) / len) * 34 * u };
                    return (
                      <g className="pointer-events-auto">
                        <line x1={top.x} y1={top.y} x2={rot.x} y2={rot.y} stroke="#7c3aed" strokeWidth={1.5 * u} />
                        <circle cx={rot.x} cy={rot.y} r={9 * u} fill="#fff" stroke="#7c3aed" strokeWidth={2 * u} style={{ cursor: "grab" }} onPointerDown={(e) => startHandle(e, "rot")} />
                        {handlePts(p).filter(([hd]) => hd.length === 2 || edgeOk).map(([hd, q]) => (
                          hd.length === 2
                            ? <circle key={hd} cx={q.x} cy={q.y} r={7 * u} fill="#fff" stroke="#7c3aed" strokeWidth={2 * u} style={{ cursor: cursorFor(hd) }} onPointerDown={(e) => startHandle(e, hd)} />
                            : <rect key={hd} x={q.x - (hd === "n" || hd === "s" ? 12 : 4) * u} y={q.y - (hd === "n" || hd === "s" ? 4 : 12) * u} width={(hd === "n" || hd === "s" ? 24 : 8) * u} height={(hd === "n" || hd === "s" ? 8 : 24) * u} rx={4 * u} fill="#fff" stroke="#7c3aed" strokeWidth={2 * u} style={{ cursor: cursorFor(hd) }} onPointerDown={(e) => startHandle(e, hd)} />
                        ))}
                      </g>
                    );
                  })()}
                </svg>
              )}
              {angleTip && overlay?.polys[0] && (
                <span className="pointer-events-none absolute rounded bg-[#3d0b80] px-1.5 py-0.5 text-xs text-white" style={{ left: overlay.polys[0][0].x * zoom, top: overlay.polys[0][0].y * zoom - 28 }}>{angleTip}</span>
              )}
              {editingText && textBox && textStyle && (
                <textarea
                  autoFocus
                  defaultValue={textValue(editingText)}
                  onBlur={(e) => finishText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") { e.preventDefault(); finishText(null); }
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); }
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute z-10 resize-none overflow-hidden rounded-sm border-0 bg-white/85 p-0 leading-[1.08] outline outline-2 outline-[#7c3aed]"
                  style={{
                    left: textBox.x * zoom - 6, top: textBox.y * zoom - 6, minWidth: Math.max(80, textBox.w * zoom + 12), minHeight: textBox.h * zoom + 12,
                    fontFamily: textStyle.fontFamily, fontWeight: textStyle.fontWeight, fontSize: textStyle.fontSize, color: textStyle.color, textAlign: textStyle.align,
                    width: Math.max(80, textBox.w * zoom + 12), padding: 6, whiteSpace: "pre",
                  }}
                  ref={(t) => { if (t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; t.style.width = `${Math.max(textBox.w * zoom + 12, Math.min(W * zoom, t.scrollWidth + 4))}px`; } }}
                  onInput={(e) => { const t = e.currentTarget; t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; t.style.width = `${Math.max(textBox.w * zoom + 12, Math.min(W * zoom, t.scrollWidth + 4))}px`; }}
                />
              )}
            </div>
          </div>
        </div>
          {/* Barra flutuante do elemento selecionado */}
          {selected.length > 0 && !editingText && !isBackground(selected[0], W, H) && (
            <div className="absolute bottom-3 left-1/2 z-20 flex max-w-[95%] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 rounded-xl border bg-background/95 p-1 shadow-lg backdrop-blur">
              <ToolBtn title="Duplicar (Ctrl+D)" onClick={duplicate}><Copy className="h-4 w-4" /></ToolBtn>
              <ToolBtn title="Espelhar na horizontal" onClick={() => flip("h")}><FlipHorizontal2 className="h-4 w-4" /></ToolBtn>
              <ToolBtn title="Espelhar na vertical" onClick={() => flip("v")}><FlipVertical2 className="h-4 w-4" /></ToolBtn>
              <ToolBtn title="Girar 90°" onClick={() => rotateBy(90)}><RotateCw className="h-4 w-4" /></ToolBtn>
              <ToolBtn title="Trazer para frente (Ctrl+])" onClick={forward}><ArrowUpToLine className="h-4 w-4" /></ToolBtn>
              <ToolBtn title="Mandar para trás (Ctrl+[)" onClick={backward}><ArrowDownToLine className="h-4 w-4" /></ToolBtn>
              {selected.length > 1 && <ToolBtn title="Agrupar (Ctrl+G)" onClick={group}><Group className="h-4 w-4" /></ToolBtn>}
              {single?.tagName === "g" && <ToolBtn title="Desagrupar (Ctrl+Shift+G)" onClick={ungroup}><Ungroup className="h-4 w-4" /></ToolBtn>}
              <ToolBtn title={isLocked(selected[0]) ? "Destravar" : "Travar"} onClick={() => selected.forEach((s) => toggleLock(s))}>{isLocked(selected[0]) ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}</ToolBtn>
              <ToolBtn title="Apagar (Delete)" onClick={remove} danger><Trash2 className="h-4 w-4" /></ToolBtn>
            </div>
          )}
        </div>

        {/* Painel da direita */}
        <aside className="flex max-h-[45vh] w-full shrink-0 flex-col border-t md:max-h-none md:w-80 md:border-l md:border-t-0">
          <div className="grid grid-cols-2 border-b text-sm">
            <button className={cn("flex items-center justify-center gap-1.5 py-2.5 font-medium text-muted-foreground", rightTab === "props" && "border-b-2 border-[#7c00ae] text-foreground")} onClick={() => setRightTab("props")}><SlidersHorizontal className="h-4 w-4" />Propriedades</button>
            <button className={cn("flex items-center justify-center gap-1.5 py-2.5 font-medium text-muted-foreground", rightTab === "camadas" && "border-b-2 border-[#7c00ae] text-foreground")} onClick={() => setRightTab("camadas")}><Layers className="h-4 w-4" />Camadas</button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {rightTab === "camadas" ? (
              <LayersPanel
                layers={rootLayers().slice().reverse()}
                key={version}
                w={W} h={H}
                selected={selected}
                onSelect={(el, add) => setSelected(add ? (selected.includes(el) ? selected.filter((s) => s !== el) : [...selected, el]) : [el])}
                onToggleHidden={toggleHidden}
                onToggleLock={toggleLock}
                onRename={(el, name) => setAttr(el, "data-name", name || null)}
                onReorder={(dragged, targetEl, above) => { if (dragged === targetEl) return; if (above) targetEl.after(dragged); else targetEl.before(dragged); commit(); }}
              />
            ) : single ? (
              <Inspector
                key={`${single.getAttribute("data-eid")}-${rev}`}
                el={single} isBg={isBackground(single, W, H)} locked={isLocked(single)}
                box={boxOf([single])}
                rotation={((Math.atan2(ownMatrix(single).b, ownMatrix(single).a) * 180) / Math.PI + 360) % 360}
                shadow={single.getAttribute("filter") === `url(#${SHADOW_ID})`}
                setAttr={setAttr} commit={commit} bump={bump} tag={tag}
                actions={{ moveBy, scaleBy, align, setRotation, toggleShadow, editText: () => setEditingText(single as unknown as SVGTextElement) }}
                onReplaceImage={(f) => uploadImage(f, single)}
              />
            ) : selected.length > 1 ? (
              <div className="space-y-4 text-sm">
                <p className="font-semibold">{selected.length} elementos selecionados</p>
                <AlignRow onAlign={align} hint="Alinhar entre si" />
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={group}><Group className="h-3.5 w-3.5" />Agrupar</Button>
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={toggleShadow}>Sombra</Button>
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={duplicate}><Copy className="h-3.5 w-3.5" />Duplicar</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-sm">
                <p className="text-muted-foreground">Clique num elemento para editar; dois cliques num texto escrevem direto na arte. Arraste as bolinhas para redimensionar e a de cima para girar.</p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  <li><b>Shift + clique</b> ou arrastar no fundo: selecionar vários</li>
                  <li><b>Alt/Ctrl + clique</b>: pegar uma peça dentro do grupo</li>
                  <li><b>Setas</b>: mover 1 px (Shift: 10 px)</li>
                  <li><b>Ctrl+C / V / D</b>: copiar, colar, duplicar</li>
                  <li><b>Ctrl+G</b>: agrupar · <b>Ctrl+Shift+G</b>: desagrupar</li>
                  <li><b>Espaço + arrastar</b>: mover a tela · <b>Ctrl + roda</b>: zoom</li>
                  <li>Cole (Ctrl+V) ou arraste uma imagem do computador para a arte</li>
                </ul>
                {bgEl() && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">Cor do fundo</p>
                    <ColorField value={bgEl()!.getAttribute("fill")} onChange={(v) => setAttr(bgEl()!, "fill", v)} />
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// ─── Peças da interface ───────────────────────────────────────────────────────

function ToolBtn({ title, onClick, children, danger }: { title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return <button title={title} onClick={onClick} className={cn("flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground", danger && "text-destructive hover:text-destructive")}>{children}</button>;
}

function AlignRow({ onAlign, hint }: { onAlign: (w: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => void; hint: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{hint}</p>
      <div className="grid grid-cols-6 gap-1">
        <ToolBtn title="Esquerda" onClick={() => onAlign("left")}><AlignStartVertical className="h-4 w-4" /></ToolBtn>
        <ToolBtn title="Centro (horizontal)" onClick={() => onAlign("hcenter")}><AlignCenterVertical className="h-4 w-4" /></ToolBtn>
        <ToolBtn title="Direita" onClick={() => onAlign("right")}><AlignEndVertical className="h-4 w-4" /></ToolBtn>
        <ToolBtn title="Topo" onClick={() => onAlign("top")}><AlignStartHorizontal className="h-4 w-4" /></ToolBtn>
        <ToolBtn title="Meio (vertical)" onClick={() => onAlign("vcenter")}><AlignCenterHorizontal className="h-4 w-4" /></ToolBtn>
        <ToolBtn title="Base" onClick={() => onAlign("bottom")}><AlignEndHorizontal className="h-4 w-4" /></ToolBtn>
      </div>
    </div>
  );
}

function LeftPanel({ tab, onAsset, onText, onShape, uploads, onUpload, onPlaceUpload, bg, onBgColor }: {
  tab: LeftTab; onAsset: (a: Asset) => void; onText: (p: "titulo" | "subtitulo" | "corpo" | "destaque") => void;
  onShape: (k: "rect" | "card" | "circle" | "line" | "triangle" | "star" | "pill" | "button") => void;
  uploads: Array<{ url: string; w: number; h: number }>; onUpload: (f: File) => void; onPlaceUpload: (url: string, d: { w: number; h: number }) => void;
  bg: Element | null; onBgColor: (c: string) => void;
}) {
  const [q, setQ] = useState("");
  if (tab === "elementos") {
    const groups = ["Ane", "Ícones 3D", "Logos", "Raios"] as const;
    const match = (a: Asset) => !q || `${a.group} ${a.label}`.toLowerCase().includes(q.toLowerCase());
    return (
      <div className="space-y-4">
        <div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar (ex.: Ane, carteira, logo)" className="h-9 pl-8 text-sm" /></div>
        {groups.map((g) => {
          const items = BRAND_IMAGES.filter((a) => a.group === g && match(a));
          if (!items.length) return null;
          return (
            <section key={g} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</p>
              {g === "Logos" && <p className="text-[11px] text-muted-foreground">Padrão: só o logo da Alle. Allp Fit só em artes de parceria.</p>}
              <div className={cn("grid gap-2", g === "Logos" ? "grid-cols-2" : "grid-cols-3")}>
                {items.map((a) => (
                  <button key={a.href} title={a.label} onClick={() => onAsset(a)} draggable onDragStart={(e) => e.dataTransfer.setData("text/x-alle-asset", a.href)}
                    className={cn("flex aspect-square items-center justify-center overflow-hidden rounded-lg border p-1.5 hover:border-[#7c00ae] hover:bg-[#7c00ae]/5", g === "Logos" && (a.href.includes("branco") || a.href.includes("mono")) ? "bg-[#3d0b80]" : "bg-muted/30", g === "Logos" && "aspect-[2/1]")}>
                    <img src={assetUrl(a.href)} alt={a.label} loading="lazy" className="max-h-full max-w-full object-contain" />
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    );
  }
  if (tab === "texto") {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Clique para adicionar e já sair escrevendo.</p>
        <button onClick={() => onText("titulo")} className="w-full rounded-lg border p-3 text-left hover:border-[#7c00ae]"><span className="block font-['Bebas_Neue'] text-3xl leading-none text-[#3d0b80]">Adicionar título</span></button>
        <button onClick={() => onText("destaque")} className="w-full rounded-lg border p-3 text-left hover:border-[#7c00ae]"><span className="block font-['Bebas_Neue'] text-3xl leading-none text-[#ff7300]">Número em destaque</span></button>
        <button onClick={() => onText("subtitulo")} className="w-full rounded-lg border p-3 text-left hover:border-[#7c00ae]"><span className="block font-[Montserrat] text-lg font-extrabold text-[#3d0b80]">Adicionar subtítulo</span></button>
        <button onClick={() => onText("corpo")} className="w-full rounded-lg border p-3 text-left hover:border-[#7c00ae]"><span className="block font-[Montserrat] text-sm font-medium text-[#3d0b80]">Adicionar texto de apoio</span></button>
      </div>
    );
  }
  if (tab === "formas") {
    const shapes = [
      ["rect", "Retângulo", <Square key="i" className="h-7 w-7" />], ["card", "Card com sombra", <Square key="i" className="h-7 w-7 fill-[#3d0b80] text-[#3d0b80]" />],
      ["circle", "Círculo", <Circle key="i" className="h-7 w-7" />], ["triangle", "Triângulo", <Triangle key="i" className="h-7 w-7" />],
      ["star", "Estrela", <Star key="i" className="h-7 w-7" />], ["line", "Linha", <Minus key="i" className="h-7 w-7" />],
      ["pill", "Faixa de destaque", <span key="i" className="rounded bg-[#7c00ae] px-2 text-xs font-bold text-white">texto</span>],
      ["button", "Botão de CTA", <span key="i" className="rounded-full bg-gradient-to-br from-[#ffa040] to-[#ff5a00] px-3 py-1 text-[10px] font-black text-white">COMENTE</span>],
    ] as const;
    return (
      <div className="grid grid-cols-2 gap-2">
        {shapes.map(([k, label, icon]) => (
          <button key={k} onClick={() => onShape(k)} className="flex flex-col items-center justify-center gap-1.5 rounded-lg border p-3 text-xs text-muted-foreground hover:border-[#7c00ae] hover:text-foreground">{icon}{label}</button>
        ))}
        <p className="col-span-2 text-[11px] text-muted-foreground">Botões sem seta, como no padrão da Alle.</p>
      </div>
    );
  }
  if (tab === "fundos") {
    return (
      <div className="space-y-4">
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Cor do fundo</p>
          <div className="grid grid-cols-6 gap-1.5">
            {PALETTE.map((c) => <button key={c} title={c} onClick={() => onBgColor(c)} className={cn("aspect-square rounded-md border", toHex(bg?.getAttribute("fill") ?? null) === c.toLowerCase() && "ring-2 ring-[#7c00ae] ring-offset-1")} style={{ background: c }} />)}
          </div>
          <input type="color" onChange={(e) => onBgColor(e.target.value)} className="h-8 w-full cursor-pointer rounded border bg-transparent" title="Outra cor" />
        </section>
        <section className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fundos da Alle</p>
          <div className="grid grid-cols-2 gap-2">
            {BRAND_IMAGES.filter((a) => a.group === "Fundos").map((a) => (
              <button key={a.href} title={a.label} onClick={() => onAsset(a)} className="overflow-hidden rounded-lg border hover:border-[#7c00ae]">
                <img src={assetUrl(a.href)} alt={a.label} loading="lazy" className="aspect-[4/5] w-full object-cover" />
                <span className="block px-1.5 py-1 text-left text-[11px] text-muted-foreground">{a.label}</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">O fundo entra atrás de tudo; arraste nas Camadas se quiser mudar.</p>
        </section>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <label className="flex h-24 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed text-sm text-muted-foreground hover:border-[#7c00ae] hover:text-foreground">
        <ImagePlus className="h-6 w-6" />Enviar imagem (PNG, JPG, WEBP)
        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onUpload(f); }} />
      </label>
      <p className="text-[11px] text-muted-foreground">Também dá para colar (Ctrl+V) ou arrastar a imagem direto na arte.</p>
      {uploads.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {uploads.map((u) => (
            <button key={u.url} onClick={() => onPlaceUpload(u.url, u)} className="overflow-hidden rounded-lg border hover:border-[#7c00ae]"><img src={u.url} alt="" className="aspect-square w-full object-cover" /></button>
          ))}
        </div>
      )}
      {!uploads.length && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ImageIcon className="h-3.5 w-3.5" />As imagens enviadas nesta edição aparecem aqui.</p>}
    </div>
  );
}

function LayersPanel({ layers, w, h, selected, onSelect, onToggleHidden, onToggleLock, onRename, onReorder }: {
  layers: SVGGraphicsElement[]; w: number; h: number; selected: SVGGraphicsElement[];
  onSelect: (el: SVGGraphicsElement, add: boolean) => void; onToggleHidden: (el: Element) => void; onToggleLock: (el: Element) => void;
  onRename: (el: Element, name: string) => void; onReorder: (dragged: Element, target: Element, above: boolean) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  if (!layers.length) return <p className="text-sm text-muted-foreground">A arte ainda não tem camadas.</p>;
  return (
    <div className="space-y-1">
      <p className="mb-2 text-xs text-muted-foreground">De cima (frente) para baixo (fundo). Arraste para reordenar; dois cliques no nome para renomear.</p>
      {layers.map((el) => {
        const id = el.getAttribute("data-eid") ?? "";
        const sel = selected.includes(el);
        const thumb = el.tagName === "image" ? el.getAttribute("href") : null;
        return (
          <div key={id} draggable
            onDragStart={(e) => { setDragId(id); e.dataTransfer.effectAllowed = "move"; }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dragged = layers.find((l) => l.getAttribute("data-eid") === dragId);
              if (!dragged) return;
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              onReorder(dragged, el, e.clientY < r.top + r.height / 2);
              setDragId(null);
            }}
            onClick={(e) => onSelect(el, e.shiftKey || e.ctrlKey || e.metaKey)}
            className={cn("group flex cursor-pointer items-center gap-1.5 rounded-md border px-1.5 py-1 text-sm", sel ? "border-[#7c00ae] bg-[#7c00ae]/10" : "border-transparent hover:bg-accent", isHidden(el) && "opacity-50")}
          >
            <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground" />
            <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted/40 text-[10px] text-muted-foreground">
              {thumb ? <img src={thumb} alt="" className="max-h-full max-w-full object-contain" /> : el.tagName === "text" ? "T" : el.tagName === "g" ? <Group className="h-3.5 w-3.5" /> : <span className="h-3.5 w-3.5 rounded-sm" style={{ background: el.getAttribute("fill")?.startsWith("url(") ? "#7c00ae" : el.getAttribute("fill") ?? "#ccc" }} />}
            </span>
            {renaming === id ? (
              <Input autoFocus defaultValue={layerName(el, w, h)} className="h-7 flex-1 text-xs" onClick={(e) => e.stopPropagation()}
                onBlur={(e) => { onRename(el, e.target.value.trim()); setRenaming(null); }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
            ) : (
              <span className="min-w-0 flex-1 truncate" onDoubleClick={(e) => { e.stopPropagation(); setRenaming(id); }}>{layerName(el, w, h)}</span>
            )}
            <button title={isHidden(el) ? "Mostrar" : "Ocultar"} onClick={(e) => { e.stopPropagation(); onToggleHidden(el); }} className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground">{isHidden(el) ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</button>
            <button title={el.hasAttribute("data-locked") ? "Destravar" : "Travar"} onClick={(e) => { e.stopPropagation(); onToggleLock(el); }} className={cn("rounded p-1 hover:bg-background", el.hasAttribute("data-locked") ? "text-[#7c00ae]" : "text-muted-foreground opacity-0 group-hover:opacity-100")}>{el.hasAttribute("data-locked") ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}</button>
          </div>
        );
      })}
    </div>
  );
}

function ColorField({ value, onChange }: { value: string | null; onChange: (v: string) => void }) {
  const gradient = value?.startsWith("url(");
  const hex = toHex(gradient ? null : value);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer rounded border bg-transparent" />
        <Input defaultValue={gradient ? "degradê" : hex} key={value ?? ""} onBlur={(e) => /^#[0-9a-f]{6}$/i.test(e.target.value) && onChange(e.target.value)} className="h-8 font-mono text-xs" />
      </div>
      <div className="flex flex-wrap gap-1">
        {PALETTE.map((c) => <button key={c} title={c} onClick={() => onChange(c)} className="h-5 w-5 rounded border" style={{ background: c }} />)}
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange, step = 1, suffix }: { label: string; value: number; onChange: (v: number) => void; step?: number; suffix?: string }) {
  return (
    <label className="block space-y-1 text-xs font-medium text-muted-foreground">{label}{suffix ? ` (${suffix})` : ""}
      <Input type="number" step={step} defaultValue={Math.round(value * 100) / 100} key={Math.round(value * 100)} onBlur={(e) => e.target.value !== "" && Number(e.target.value) !== Math.round(value * 100) / 100 && onChange(Number(e.target.value))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} className="h-8 text-sm text-foreground" />
    </label>
  );
}

type InspectorActions = {
  moveBy: (dx: number, dy: number) => void; scaleBy: (f: number) => void;
  align: (w: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") => void; setRotation: (deg: number) => void;
  toggleShadow: () => void; editText: () => void;
};

function Inspector({ el, isBg, locked, box, rotation, shadow, setAttr, commit, bump, tag, actions, onReplaceImage }: {
  el: SVGGraphicsElement; isBg: boolean; locked: boolean; box: Box | null; rotation: number; shadow: boolean;
  setAttr: (el: Element, name: string, value: string | null, record?: boolean) => void;
  commit: () => void; bump: () => void; tag: (el: Element) => void; actions: InspectorActions; onReplaceImage: (f: File) => void;
}) {
  const kind = el.tagName;
  const label = isBg ? "Fundo" : ({ g: "Grupo", text: "Texto", rect: "Retângulo", circle: "Círculo", ellipse: "Elipse", image: "Imagem", path: "Forma", polygon: "Forma", polyline: "Linha", line: "Linha" } as Record<string, string>)[kind] ?? kind;
  const opacity = num(el.getAttribute("opacity"), 1);
  const hasFill = kind !== "image" && kind !== "line" && kind !== "g" && el.getAttribute("fill") !== "none";
  const hasStroke = (!!el.getAttribute("stroke") && el.getAttribute("stroke") !== "none") || kind === "line";

  return (
    <div className="space-y-5 text-sm">
      <div className="flex items-center justify-between">
        <p className="font-semibold">{label}</p>
        {locked && <span className="flex items-center gap-1 text-xs text-[#7c00ae]"><Lock className="h-3 w-3" />Travado</span>}
      </div>

      {kind === "text" && <TextPanel el={el} setAttr={setAttr} commit={commit} bump={bump} tag={tag} onEditInline={actions.editText} />}
      {kind === "g" && <GroupColors el={el} commit={commit} />}

      {!isBg && !locked && box && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Posição e tamanho</p>
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="X" value={box.x} onChange={(v) => actions.moveBy(v - box.x, 0)} />
            <NumberField label="Y" value={box.y} onChange={(v) => actions.moveBy(0, v - box.y)} />
            <NumberField label="Largura" value={box.w} onChange={(v) => v > 0 && actions.scaleBy(v / box.w)} />
            <NumberField label="Giro" suffix="°" value={rotation > 180 ? rotation - 360 : rotation} onChange={(v) => actions.setRotation(v)} />
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={() => actions.scaleBy(1 / 1.1)}><Minus className="h-3.5 w-3.5" />Menor</Button>
            <Button variant="outline" size="sm" className="flex-1 gap-1" onClick={() => actions.scaleBy(1.1)}><Plus className="h-3.5 w-3.5" />Maior</Button>
          </div>
        </div>
      )}

      {!isBg && !locked && <AlignRow onAlign={actions.align} hint="Alinhar na página" />}

      {kind === "rect" && !isBg && (
        <NumberField label="Cantos arredondados" value={num(el.getAttribute("rx"))} onChange={(v) => { setAttr(el, "rx", String(v), false); setAttr(el, "ry", null); }} />
      )}
      {kind === "image" && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Trocar imagem</p>
          <select className="h-8 w-full rounded-md border bg-background px-2 text-sm" value="" onChange={(e) => { if (e.target.value) { setImageHref(el, e.target.value); commit(); } }}>
            <option value="">Arquivo da marca…</option>
            {BRAND_IMAGES.map((b) => <option key={b.href} value={b.href}>{b.group} · {b.label}</option>)}
          </select>
          <label className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-sm hover:bg-accent">
            <ImagePlus className="h-3.5 w-3.5" />Enviar outra imagem
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onReplaceImage(f); }} />
          </label>
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">Encaixe
            <select className="h-8 w-full rounded-md border bg-background px-2 text-sm text-foreground" value={(el.getAttribute("preserveAspectRatio") ?? "xMidYMid meet").includes("slice") ? "slice" : "meet"}
              onChange={(e) => setAttr(el, "preserveAspectRatio", e.target.value === "slice" ? "xMidYMid slice" : "xMidYMid meet")}>
              <option value="meet">Mostrar a imagem inteira</option><option value="slice">Preencher o quadro (recorta)</option>
            </select>
          </label>
        </div>
      )}

      {hasFill && kind !== "text" && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Cor</p>
          <ColorField value={el.getAttribute("fill") ?? "#000000"} onChange={(v) => setAttr(el, "fill", v)} />
        </div>
      )}
      {hasStroke && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Cor do contorno</p>
          <ColorField value={el.getAttribute("stroke")} onChange={(v) => setAttr(el, "stroke", v)} />
          <NumberField label="Espessura do contorno" value={num(el.getAttribute("stroke-width"), 1)} onChange={(v) => setAttr(el, "stroke-width", String(v))} />
        </div>
      )}
      {!isBg && !hasStroke && ["rect", "circle", "ellipse", "path", "polygon"].includes(kind) && (
        <Button variant="outline" size="sm" className="w-full" onClick={() => { el.setAttribute("stroke", "#ff7300"); setAttr(el, "stroke-width", "6"); }}>Adicionar contorno</Button>
      )}

      <label className="block space-y-1 text-xs font-medium text-muted-foreground">Transparência: {Math.round(opacity * 100)}%
        <input type="range" min={0} max={100} defaultValue={Math.round(opacity * 100)} className="w-full accent-[#7c00ae]"
          onChange={(e) => setAttr(el, "opacity", Number(e.target.value) >= 100 ? null : String(Number(e.target.value) / 100), false)}
          onPointerUp={() => commit()} />
      </label>
      {!isBg && (
        <label className="flex items-center justify-between rounded-md border px-3 py-2 text-xs font-medium">Sombra
          <input type="checkbox" checked={shadow} onChange={actions.toggleShadow} className="h-4 w-4 accent-[#7c00ae]" />
        </label>
      )}
    </div>
  );
}

/** Cores usadas dentro de um grupo: trocar uma cor troca em todas as peças que a usam. */
function GroupColors({ el, commit }: { el: SVGGraphicsElement; commit: () => void }) {
  const nodes = [el, ...Array.from(el.querySelectorAll("*"))];
  const colors = [...new Set(nodes.flatMap((n) => COLOR_ATTRS.map((a) => n.getAttribute(a)).filter((c): c is string => !!c && c !== "none" && !c.startsWith("url(")).map(toHex)))];
  const recolor = (from: string, to: string) => {
    for (const n of nodes) for (const a of COLOR_ATTRS) { const c = n.getAttribute(a); if (c && c !== "none" && !c.startsWith("url(") && toHex(c) === from) n.setAttribute(a, to); }
    commit();
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Dê dois cliques numa parte do grupo (ou Alt/Ctrl + clique) para editar só ela.</p>
      {colors.length > 0 && <p className="text-xs font-medium text-muted-foreground">Cores do grupo</p>}
      {colors.map((c) => <ColorField key={c} value={c} onChange={(v) => recolor(c, toHex(v))} />)}
    </div>
  );
}

function TextPanel({ el, setAttr, commit, bump, tag, onEditInline }: {
  el: SVGGraphicsElement; setAttr: (el: Element, name: string, value: string | null, record?: boolean) => void; commit: () => void; bump: () => void; tag: (el: Element) => void; onEditInline: () => void;
}) {
  const runs = Array.from(el.children).filter((c) => c.tagName === "tspan");
  const first = runs[0] ?? el;
  const fontSize = num(el.getAttribute("font-size") ?? first.getAttribute("font-size"), 40);
  const weight = el.getAttribute("font-weight") ?? first.getAttribute("font-weight") ?? "400";
  const anchor = el.getAttribute("text-anchor") ?? "start";
  const family = (el.getAttribute("font-family") ?? first.getAttribute("font-family") ?? "Montserrat").replace(/['"]/g, "");
  const isBebas = family.startsWith("Bebas");
  const spacing = num(el.getAttribute("letter-spacing"), 0);
  const lineRuns = runs.filter((r) => r.hasAttribute("dy"));
  const lineGap = lineRuns.length ? num(lineRuns[0].getAttribute("dy"), fontSize * 1.15) / fontSize : null;

  const setForAll = (name: string, value: string | null) => {
    runs.forEach((r) => r.removeAttribute(name));
    setAttr(el, name, value);
  };
  /** Muda a posição x do texto e das linhas para o novo alinhamento, sem o texto pular de lugar. */
  const setAnchor = (next: string) => {
    const b = el.getBBox();
    const x = next === "middle" ? b.x + b.width / 2 : next === "end" ? b.x + b.width : b.x;
    const xs = [el, ...runs.filter((r) => r.hasAttribute("x"))];
    xs.forEach((n) => n.setAttribute("x", String(Math.round(x * 100) / 100)));
    setAttr(el, "text-anchor", next === "start" ? null : next);
  };

  return (
    <div className="space-y-3">
      <Button variant="secondary" size="sm" className="w-full gap-1.5" onClick={onEditInline}><Type className="h-3.5 w-3.5" />Escrever na arte (ou dois cliques)</Button>
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">{runs.length > 1 ? "Linhas (ou trechos) do texto" : "Texto"}</p>
        {(runs.length ? runs : [el]).map((r, i) => (
          <div key={r.getAttribute("data-eid") ?? i} className="flex items-start gap-1.5">
            <Textarea rows={1} defaultValue={r.textContent ?? ""}
              onChange={(e) => { r.textContent = e.target.value.replace(/\n/g, " "); bump(); }}
              onBlur={() => commit()} className="min-h-8 flex-1 resize-none py-1.5 text-sm" />
            {runs.length > 0 && <input type="color" title="Cor deste trecho" value={toHex(r.getAttribute("fill") ?? el.getAttribute("fill"))} onChange={(e) => setAttr(r, "fill", e.target.value)} className="h-8 w-8 shrink-0 cursor-pointer rounded border bg-transparent" />}
          </div>
        ))}
        {runs.length === 0 && (
          <Button variant="outline" size="sm" className="w-full gap-1" onClick={() => {
            const t = document.createElementNS(SVG_NS, "tspan");
            t.textContent = " destaque";
            t.setAttribute("fill", "#ff7300");
            tag(t);
            if (!el.querySelector("tspan")) { const head = document.createElementNS(SVG_NS, "tspan"); head.textContent = el.textContent ?? ""; tag(head); el.textContent = ""; el.appendChild(head); }
            el.appendChild(t);
            commit();
          }}><Plus className="h-3.5 w-3.5" />Trecho com outra cor</Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 block space-y-1 text-xs font-medium text-muted-foreground">Fonte
          <select value={isBebas ? "Bebas Neue" : "Montserrat"} onChange={(e) => {
            runs.forEach((r) => r.removeAttribute("font-family"));
            el.setAttribute("font-family", e.target.value);
            if (e.target.value === "Bebas Neue") { runs.forEach((r) => r.removeAttribute("font-weight")); el.removeAttribute("font-weight"); runs.forEach((r) => r.removeAttribute("font-size")); el.setAttribute("font-size", String(Math.round(fontSize * 1.6))); }
            else { el.setAttribute("font-weight", "800"); runs.forEach((r) => r.removeAttribute("font-size")); el.setAttribute("font-size", String(Math.round(fontSize / 1.6))); }
            commit();
          }} className="h-8 w-full rounded-md border bg-background px-2 text-sm text-foreground">
            {FONTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <NumberField label="Tamanho" value={fontSize} onChange={(v) => setForAll("font-size", String(v))} />
        {!isBebas ? (
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">Peso
            <select value={weight} onChange={(e) => setForAll("font-weight", e.target.value)} className="h-8 w-full rounded-md border bg-background px-2 text-sm text-foreground">
              {WEIGHTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        ) : <span />}
        <NumberField label="Espaço entre letras" value={spacing} onChange={(v) => setAttr(el, "letter-spacing", v ? String(v) : null)} />
        {lineGap !== null && (
          <NumberField label="Espaço entre linhas" step={0.05} value={lineGap} onChange={(v) => { lineRuns.forEach((r) => r.setAttribute("dy", String(Math.round(v * fontSize)))); commit(); }} />
        )}
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Cor do texto todo</p>
        <ColorField value={el.getAttribute("fill") ?? first.getAttribute("fill")} onChange={(v) => { runs.forEach((r) => r.removeAttribute("fill")); setAttr(el, "fill", v); }} />
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Alinhamento do texto</p>
        <div className="grid grid-cols-3 gap-1">
          {([["start", "Esquerda"], ["middle", "Centro"], ["end", "Direita"]] as const).map(([v, l]) => (
            <Button key={v} variant={anchor === v ? "default" : "outline"} size="sm" className={cn("h-8 text-xs", anchor === v && "bg-[#7c00ae] hover:bg-[#7c00ae]")} onClick={() => setAnchor(v)}>{l}</Button>
          ))}
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">Na arte, Enter quebra a linha; Ctrl+Enter ou clicar fora termina.</p>
    </div>
  );
}
