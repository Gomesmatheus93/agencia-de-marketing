import "dotenv/config";
import dns from "node:dns";
import { sql } from "drizzle-orm";
import express from "express";
import { createServer } from "http";
import net from "net";
import path from "path";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { startInstagramPostScheduler } from "./instagramPostScheduler";
import { failStaleRuns } from "../agents/store";
import { startNewsDigestScheduler } from "./newsDigestScheduler";
import { startCommentAlertScheduler } from "./commentAlertScheduler";
import { startMetricsScheduler } from "./metricsScheduler";
import { startInstagramTokenRefreshScheduler } from "./instagramTokenRefreshScheduler";
import { autoGenerateFromNews } from "./newsAutoGenerator";
import { handleAggregatorWebhook, buildDigestTextMessage } from "./aggregatorWebhook";
import { serveStatic, setupVite } from "./vite";
import { validateRequiredEnv, ENV } from "./env";
import { assertCryptoKeys } from "./crypto";
import { securityHeaders, csrfCookieSetter, csrfGuard, deviceIdCookie, permissionsPolicy, landingCsp } from "./httpSecurity";
import { handleIncomingDm, resolveShortLink } from "../dmAutoReply";
import { SsoError, loginWithAlleToken } from "./alleSso";
import { buildUnitKitZip } from "../unitPortal";
import { notifyInboxActivity } from "../inboxRouter";
import { sdk } from "./sdk";
import { storagePut, getMetaFetchableStorageUrl, getPresignedUploadUrl, buildAwsPublicUrl, ensureS3CorsConfigured } from "../storage";
import * as db from "../db";
import { isPrivateOrLinkLocalHost, safeFetch } from "./ssrfGuard";

// Comparação em tempo constante do X-Api-Key contra N8N_SECRET, evitando
// timing attacks que uma comparação `!==` simples permitiria.
function isValidN8nApiKey(apiKey: unknown): boolean {
  if (!ENV.n8nSecret || typeof apiKey !== "string") return false;
  const provided = Buffer.from(apiKey);
  const expected = Buffer.from(ENV.n8nSecret);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

function approvalHtmlPage(ok: boolean, action: string, reason?: string): string {
  const icon = ok ? "✅" : "❌";
  const title = ok ? `Post ${action}!` : "Não foi possível processar";
  const msg = ok
    ? action === "aprovado"
      ? "O post foi aprovado e será publicado na data agendada."
      : "O post foi rejeitado e não será publicado."
    : (reason ?? "Link inválido ou expirado.");
  const color = ok ? (action === "aprovado" ? "#166534" : "#991b1b") : "#92400e";
  const bg = ok ? (action === "aprovado" ? "#f0fdf4" : "#fff1f2") : "#fffbeb";
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: ${bg}; padding: 1rem; }
    .card { background: white; border-radius: 16px; padding: 2.5rem 2rem;
      text-align: center; max-width: 400px; width: 100%;
      box-shadow: 0 4px 24px rgba(0,0,0,.08); }
    .icon { font-size: 3.5rem; margin-bottom: 1rem; }
    h1 { font-size: 1.4rem; font-weight: 700; color: ${color}; margin-bottom: .5rem; }
    p { font-size: .95rem; color: #6b7280; line-height: 1.5; }
    a { display: inline-block; margin-top: 1.5rem; font-size: .85rem;
      color: #7c3aed; text-decoration: none; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${icon}</div>
    <h1>${title}</h1>
    <p>${msg}</p>
    <a href="/app">Abrir plataforma</a>
  </div>
</body>
</html>`;
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

// Em containers/produção o host frequentemente anuncia rota IPv6 sem conectividade
// real de saída. O fetch nativo (undici) não faz fallback confiável para IPv4 nesse
// caso e lança "TypeError: fetch failed" em chamadas de API externas (ex: HeyGen).
// Forçar IPv4 primeiro elimina essa classe de falha intermitente.
dns.setDefaultResultOrder("ipv4first");

async function startServer() {
  validateRequiredEnv();
  assertCryptoKeys();

  const app = express();
  const server = createServer(app);
  // Trust the first proxy so req.protocol reflects x-forwarded-proto (needed for cookies and OAuth in production)
  app.set("trust proxy", 1);
  // Security headers (helmet) + CSP/HSTS em produção.
  app.use(securityHeaders());
  app.use(landingCsp());
  // Cookie CSRF legível pelo cliente (double-submit).
  app.use(csrfCookieSetter());
  app.use(deviceIdCookie());
  app.use(permissionsPolicy());
  // Respostas da API não vão para cache (dados da conta). Os proxies de mídia
  // definem o próprio Cache-Control depois; fontes e logos da marca ficam fora.
  app.use("/api", (req, res, next) => {
    if (!req.path.startsWith("/design-assets")) res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Recebe relatórios de violação de CSP (report-only) para ajuste antes do enforce.
  app.post("/api/csp-report", express.json({ type: ["application/csp-report", "application/json"], limit: "64kb" }), (req, res) => {
    console.warn("[CSP] violação:", JSON.stringify(req.body).slice(0, 800));
    res.sendStatus(204);
  });

  app.use(express.json({ limit: "20mb" }));
  app.use(express.urlencoded({ limit: "20mb", extended: true }));

  // Health check pro orquestrador (Portainer/Traefik) saber se o container
  // está saudável — inclui uma checagem real de banco, não só "processo vivo".
  app.get("/api/health", async (_req, res) => {
    try {
      const database = await db.getDb();
      if (!database) throw new Error("DB não configurado");
      await database.execute(sql`SELECT 1`);
      res.status(200).json({ status: "ok" });
    } catch (error) {
      console.error("[health] banco indisponível:", (error as Error).message);
      res.status(503).json({ status: "error" });
    }
  });
  // Fontes e arquivos da marca usados nas artes, para o editor visual desenhar
  // no navegador igual ao renderizador do servidor.
  app.use("/api/design-assets/fonts", express.static(path.join(process.cwd(), "server/agents/design/fonts"), { maxAge: "7d" }));
  app.use("/api/design-assets/assets", express.static(path.join(process.cwd(), "server/agents/design/assets"), { maxAge: "7d" }));
  // Serve uploaded images
  app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

  // Image proxy — allows canvas to load cross-origin images without CORS taint
  app.get("/api/image-proxy", async (req, res) => {
    try { await sdk.authenticateRequest(req); } catch { res.status(401).send("Unauthorized"); return; }
    const url = typeof req.query.url === "string" ? req.query.url : "";
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      res.status(400).send("Invalid URL"); return;
    }
    try {
      const parsed = new URL(url);
      if (isPrivateOrLinkLocalHost(parsed.hostname)) {
        res.status(400).send("Forbidden URL"); return;
      }
      // For S3 private objects, generate a presigned URL so the proxy can fetch them
      const fetchUrl = await getMetaFetchableStorageUrl(url);
      const upstream = await safeFetch(fetchUrl, {
        headers: { "User-Agent": "AlleEnergia/1.0 render-proxy", Accept: "image/*" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!upstream.ok) { res.status(502).send("Upstream error"); return; }
      const ct = upstream.headers.get("content-type") ?? "image/jpeg";
      if (!ct.startsWith("image/")) { res.status(400).send("Not an image"); return; }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.set("Content-Type", ct);
      res.set("Cache-Control", "public, max-age=86400");
      res.send(buf);
    } catch {
      res.status(502).send("Failed to fetch image");
    }
  });

  // Video proxy — streams S3 videos to the browser with CORS and range-request support.
  // Direct S3 links fail in browsers because S3 buckets don't have CORS headers for the app domain.
  app.get("/api/video-proxy", async (req, res) => {
    try { await sdk.authenticateRequest(req); } catch { res.status(401).send("Unauthorized"); return; }
    const url = typeof req.query.url === "string" ? req.query.url : "";
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      res.status(400).send("Invalid URL"); return;
    }
    try {
      const parsed = new URL(url);
      if (isPrivateOrLinkLocalHost(parsed.hostname)) {
        res.status(400).send("Forbidden URL"); return;
      }
      const fetchUrl = await getMetaFetchableStorageUrl(url);
      const rangeHeader = req.headers.range;
      const upstream = await safeFetch(fetchUrl, {
        headers: {
          "User-Agent": "AlleEnergia/1.0 video-proxy",
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
        signal: AbortSignal.timeout(30_000),
      });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send("Upstream error"); return;
      }
      const ct = upstream.headers.get("content-type") ?? "video/mp4";
      if (!ct.startsWith("video/") && !ct.startsWith("application/octet-stream")) {
        res.status(400).send("Not a video"); return;
      }
      res.set("Content-Type", ct);
      res.set("Accept-Ranges", "bytes");
      res.set("Cache-Control", "public, max-age=86400");
      res.set("Access-Control-Allow-Origin", "*");
      // ?download=<nome.mp4>: o navegador salva o arquivo em vez de abrir o player.
      if (typeof req.query.download === "string") {
        const name = req.query.download.replace(/[^\w.\-]+/g, "-").slice(0, 120) || "video.mp4";
        res.set("Content-Disposition", `attachment; filename="${name}"`);
      }
      const contentRange = upstream.headers.get("content-range");
      const contentLength = upstream.headers.get("content-length");
      if (contentRange) res.set("Content-Range", contentRange);
      if (contentLength) res.set("Content-Length", contentLength);
      res.status(upstream.status);
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).send("Failed to fetch video");
    }
  });

  // Media upload endpoint — receives raw binary, bypasses tRPC's 20MB JSON limit
  const MIME_TO_EXT: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
    "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-msvideo": "avi",
  };
  app.post(
    "/api/upload-media",
    express.raw({ type: ["image/*", "video/*"], limit: "250mb" }),
    async (req, res) => {
      try {
        const user = await sdk.authenticateRequest(req);
        if (user.accountType === "unit" || user.accountType === "viewer") { res.status(403).json({ error: "Este acesso não envia arquivos." }); return; }
        const contentType = (req.headers["content-type"] ?? "application/octet-stream").split(";")[0].trim();
        // Conta restrita só envia imagem (trocar foto ao editar uma arte).
        if (user.accountType === "limited" && !contentType.startsWith("image/")) { res.status(403).json({ error: "Este acesso só envia imagens." }); return; }
        const ext = MIME_TO_EXT[contentType] ?? "bin";
        const key = `uploads/${user.id}/${randomUUID()}.${ext}`;
        const { url } = await storagePut(key, req.body as Buffer, contentType);
        res.json({ url });
      } catch (err) {
        const unauthorized = err instanceof Error && err.message.includes("Unauthorized");
        if (unauthorized) {
          res.status(401).json({ error: "Unauthorized" });
          return;
        }
        console.error("[upload-media] Erro:", err);
        res.status(500).json({ error: "Falha ao enviar o arquivo." });
      }
    }
  );

  // Presigned upload URL — returns S3 presigned PUT URL when AWS is configured
  // Clients use this to upload large files (especially videos) directly to S3,
  // bypassing the Express server and avoiding reverse-proxy body/timeout limits.
  app.post("/api/request-presigned-upload", express.json(), async (req, res) => {
    try {
      const user = await sdk.authenticateRequest(req);
      if (user.accountType === "unit" || user.accountType === "limited" || user.accountType === "viewer") { res.status(403).json({ error: "Este acesso não envia arquivos." }); return; }
      const contentType = (typeof req.body?.contentType === "string" ? req.body.contentType : "application/octet-stream").split(";")[0].trim();
      const MIME_TO_EXT: Record<string, string> = {
        "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
        "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-msvideo": "avi",
        // Materiais das unidades (mídia kit em PDF, pacotes de artes em ZIP).
        "application/pdf": "pdf", "application/zip": "zip", "application/x-zip-compressed": "zip",
      };
      const ext = MIME_TO_EXT[contentType] ?? "bin";
      const key = `uploads/${user.id}/${randomUUID()}.${ext}`;
      const presignedUrl = await getPresignedUploadUrl(key, contentType);
      if (!presignedUrl) {
        res.json({ presignedUrl: null, publicUrl: null });
        return;
      }
      const publicUrl = buildAwsPublicUrl({ bucket: process.env.AWS_BUCKET ?? "", region: process.env.AWS_REGION ?? "", publicBaseUrl: process.env.AWS_PUBLIC_BASE_URL }, key);
      res.json({ presignedUrl, publicUrl, key });
    } catch (err) {
      const unauthorized = err instanceof Error && err.message.includes("Unauthorized");
      if (unauthorized) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
      console.error("[request-presigned-upload] Erro:", err);
      res.status(500).json({ error: "Falha ao gerar URL de upload." });
    }
  });

  // ── WhatsApp approval endpoints (public, token-based) ───────────────────────
  app.get("/api/posts/approve/:token", async (req, res) => {
    const { token } = req.params;
    const result = await db.resolveApprovalToken(token, "approve");
    res.send(approvalHtmlPage(result.ok, "aprovado", result.reason));
  });

  app.get("/api/posts/reject/:token", async (req, res) => {
    const { token } = req.params;
    const result = await db.resolveApprovalToken(token, "reject");
    res.send(approvalHtmlPage(result.ok, "rejeitado", result.reason));
  });

  // Confirmação por link precisa acontecer no servidor. Assim o link funciona
  // mesmo quando o proxy/CDN da hospedagem não possui fallback para rotas SPA.
  app.get("/api/auth/verify-email", async (req, res) => {
    const rawToken = typeof req.query.token === "string" ? req.query.token : "";
    if (rawToken.length < 10) {
      res.redirect(303, "/app?email_verification=invalid");
      return;
    }
    try {
      const token = await db.peekEmailToken("verify", rawToken);
      if (!token) {
        res.redirect(303, "/app?email_verification=invalid");
        return;
      }
      await db.consumeEmailTokenById(token.id);
      await db.markEmailVerified(token.userId);
      await db.recordAudit({
        action: "email.verified",
        actorUserId: token.userId,
        ip: req.ip ?? null,
        userAgent: req.headers["user-agent"] ?? null,
      });
      res.redirect(303, "/app?email_verification=success");
    } catch (error) {
      console.error("[auth.verify-email] Falha ao confirmar e-mail:", error);
      res.redirect(303, "/app?email_verification=error");
    }
  });

  // ── Link curto para notícias do digest (evita URLs longas no template WhatsApp) ──
  app.get("/n/:id/:idx", async (req, res) => {
    const id = Number(req.params.id);
    const idx = Number(req.params.idx);
    if (!Number.isInteger(id) || !Number.isInteger(idx) || idx < 0) {
      return res.redirect(302, ENV.appBaseUrl);
    }
    const items = await db.getDigestSessionNewsItems(id);
    const target = items?.[idx]?.url;
    res.redirect(302, target || ENV.appBaseUrl);
  });

  // ── WhatsApp webhook (Meta Cloud API) ──────────────────────────────────────
  // GET: Meta verification handshake
  app.get("/api/whatsapp/webhook", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && !!ENV.whatsappVerifyToken && token === ENV.whatsappVerifyToken) {
      res.status(200).send(challenge);
    } else {
      res.status(403).send("Forbidden");
    }
  });

  // POST: incoming WhatsApp messages — match digit reply to digest session
  app.post("/api/whatsapp/webhook", express.raw({ type: "application/json" }), async (req, res) => {
    // Verify HMAC-SHA256 signature sent by Meta in X-Hub-Signature-256
    const appSecret = ENV.whatsappAppSecret;
    if (appSecret) {
      const sigHeader = req.headers["x-hub-signature-256"];
      const sigHex = typeof sigHeader === "string" ? sigHeader.replace("sha256=", "") : "";
      const expected = createHmac("sha256", appSecret).update(req.body as Buffer).digest("hex");
      const sigBuf = Buffer.from(sigHex, "hex");
      const expBuf = Buffer.from(expected, "hex");
      if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
        console.warn("[MetaWebhook] Assinatura HMAC inválida — payload rejeitado");
        res.sendStatus(403);
        return;
      }
    }

    res.sendStatus(200); // ACK Meta after signature check

    try {
      type WaEntry = {
        changes?: Array<{
          value?: {
            messages?: Array<{
              from?: string;
              type?: string;
              text?: { body?: string };
            }>;
          };
        }>;
      };
      const body = JSON.parse((req.body as Buffer).toString("utf8")) as { entry?: WaEntry[] };

      // Log everything received so we can see if replies are arriving here
      console.log("[MetaWebhook] Payload recebido:", JSON.stringify(body).slice(0, 800));

      const messages = body.entry?.flatMap((e) =>
        e.changes?.flatMap((c) => c.value?.messages ?? []) ?? []
      ) ?? [];

      console.log(`[MetaWebhook] ${messages.length} mensagem(ns) encontrada(s)`);

      for (const msg of messages) {
        console.log(`[MetaWebhook] msg type=${msg.type ?? "?"} from=${msg.from ?? "?"} body="${msg.text?.body ?? ""}"`);
        if (msg.type !== "text" || !msg.from || !msg.text?.body) continue;

        const senderNumber = msg.from;
        const text = msg.text.body.trim();
        // User can request more news by sending "0", "mais", "outras", "não gostei", etc.
        const { wantsMoreNews, sendMoreNewsDigest } = await import("./aggregatorWebhook");
        if (wantsMoreNews(text)) {
          const session = await db.getActiveDigestSession(senderNumber);
          if (!session) {
            console.log(`[MetaWebhook] "mais notícias" de ${senderNumber} mas sem sessão ativa`);
            continue;
          }
          void (async () => {
            try {
              const excludedUrls = new Set(session.newsItems.map((i) => i.url));
              await sendMoreNewsDigest(session.userId, senderNumber, excludedUrls);
              console.log(`[MetaWebhook] Mais notícias enviadas para ${senderNumber}`);
            } catch (err) {
              console.error("[MetaWebhook] Erro ao buscar mais notícias:", err);
            }
          })();
          continue;
        }

        const choiceMatch = text.match(/^[1-5]$/);
        if (!choiceMatch) {
          console.log(`[MetaWebhook] Mensagem de ${senderNumber} não é seleção (1-5): "${text}"`);
          continue;
        }

        const choiceIndex = parseInt(text, 10) - 1;

        const session = await db.getActiveDigestSession(senderNumber);
        if (!session) continue;

        const newsItem = session.newsItems[choiceIndex];
        if (!newsItem) continue;

        // Load user settings to get the aggregator webhook URL (if configured)
        const userSettings = await db.getUserDigestSettings(session.userId);
        const aggregatorWebhookUrl = userSettings?.replyWebhookUrl ?? null;

        // Fire-and-forget background generation
        void (async () => {
          // Notify aggregator about the reply immediately (before generation)
          if (aggregatorWebhookUrl) {
            fetch(aggregatorWebhookUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                event: "digest_reply",
                from: senderNumber,
                choice: choiceIndex + 1,
                timestamp: new Date().toISOString(),
                newsItem: { title: newsItem.title, url: newsItem.url, source: newsItem.source },
              }),
            }).catch((err) => console.error("[Webhook] Falha ao notificar agregador (reply):", err));
          }

          try {
            const { sendWhatsAppText } = await import("./whatsapp");
            await sendWhatsAppText(
              senderNumber,
              `⚙️ Gerando artigo, carrossel e roteiro de Reels sobre:\n*${newsItem.title}*\n\nAguarde — pode levar até 2 minutos.`
            );
            const generated = await autoGenerateFromNews(session.userId, newsItem, senderNumber);

            // Notify aggregator about the completed generation
            if (aggregatorWebhookUrl) {
              fetch(aggregatorWebhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  event: "digest_generated",
                  from: senderNumber,
                  choice: choiceIndex + 1,
                  timestamp: new Date().toISOString(),
                  newsItem: { title: newsItem.title, url: newsItem.url, source: newsItem.source },
                  articleId: generated.articleId,
                  carouselId: generated.carouselId,
                  reelsScriptId: generated.reelsScriptId,
                }),
              }).catch((err) => console.error("[Webhook] Falha ao notificar agregador (generated):", err));
            }
          } catch (err) {
            console.error("[Webhook] Erro na geração automática:", err);

            // Notify aggregator about the error
            if (aggregatorWebhookUrl) {
              fetch(aggregatorWebhookUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  event: "digest_error",
                  from: senderNumber,
                  choice: choiceIndex + 1,
                  timestamp: new Date().toISOString(),
                  newsItem: { title: newsItem.title, url: newsItem.url, source: newsItem.source },
                  error: String(err),
                }),
              }).catch(() => {});
            }

            try {
              const { sendWhatsAppText } = await import("./whatsapp");
              await sendWhatsAppText(
                senderNumber,
                `❌ Erro ao gerar o conteúdo. Tente novamente mais tarde.`
              );
            } catch { /* silent */ }
          }
        })();
      }
    } catch (err) {
      console.error("[Webhook] Erro ao processar mensagem WhatsApp:", err);
    }
  });

  // ── Agregador webhook ──────────────────────────────────────────────────────
  // POST: recebe mensagem do usuário vinda do agregador de números.
  // Processa de forma SÍNCRONA e devolve JSON estruturado imediatamente.
  // Auth: X-Api-Key header must match N8N_SECRET env var (mesma regra dos
  // demais endpoints de automação abaixo — sem isso, qualquer requisição
  // forjada poderia disparar geração de conteúdo por IA e mensagens WhatsApp).
  app.post("/api/aggregator/webhook", express.json(), (req, res) => {
    const apiKey = req.headers["x-api-key"];
    if (!isValidN8nApiKey(apiKey)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    void handleAggregatorWebhook(req, res);
  });

  /** Deixa a segunda mensagem pendente, se a automação tiver uma. */
  async function queueFollowup(automationId: number | undefined, igAccountId: string | null | undefined, recipientId: string) {
    if (!igAccountId) return;
    try {
      // Sem automation_id na chamada: usa a automação ativa da conta, se só houver uma.
      const id = automationId ?? (await db.getSingleActiveAutomationId(igAccountId));
      if (!id) return;
      const automation = await db.getCommentAutomationById(id);
      if (automation && (automation.dmFollowupMessage?.trim() || automation.dmLink?.trim())) {
        await db.createDmFollowup(id, igAccountId, recipientId);
      }
    } catch (err) {
      console.warn("[send-dm] não consegui registrar a segunda mensagem:", err);
    }
  }

  // ── n8n: match comment against active automations ────────────────────────
  // Called by n8n when Instagram sends a comment webhook.
  // Auth: X-Api-Key header must match N8N_SECRET env var.
  app.post("/api/automations/match-comment", express.json(), async (req, res) => {
    const apiKey = req.headers["x-api-key"];
    if (!isValidN8nApiKey(apiKey)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { ig_account_id, media_id, comment_text } = req.body as {
      ig_account_id?: string;
      media_id?: string;
      comment_text?: string;
    };
    if (!ig_account_id || !media_id || typeof comment_text !== "string") {
      res.status(400).json({ error: "Campos obrigatórios: ig_account_id, media_id, comment_text" });
      return;
    }
    try {
      console.log(`[CommentAutomations] Recebido: ig_account_id=${ig_account_id}, media_id=${media_id}, comment_text=${comment_text}`);
      const match = await db.matchCommentAutomation(ig_account_id, media_id, comment_text);
      console.log(`[CommentAutomations] Match: ${match ? `id=${match.id}` : "não encontrado"}`);
      if (!match) {
        res.status(404).json({ matched: false });
        return;
      }
      // Increment counter asynchronously so we don't delay the response
      void db.incrementCommentMatchedCount(match.id);
      // Fetch the access token for this user's Instagram connection
      const igConnection = await db.getInstagramConnection(match.userId);
      res.json({
        matched: true,
        automationId: match.id,
        publicReplyMessage: match.publicReplyMessage,
        dmFirstMessage: match.dmFirstMessage,
        dmFollowupMessage: match.dmFollowupMessage ?? null,
        dmLink: match.dmLink ?? null,
        accessToken: igConnection?.accessToken ?? null,
        igAccountId: igConnection?.instagramAccountId ?? null,
      });
    } catch (err) {
      console.error("[CommentAutomations] match-comment error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  // ── n8n: post public reply to a comment ─────────────────────────────────
  app.post("/api/automations/post-reply", express.json(), async (req, res) => {
    const apiKey = req.headers["x-api-key"];
    if (!isValidN8nApiKey(apiKey)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { comment_id, message, ig_account_id } = req.body as {
      comment_id?: string;
      message?: string;
      ig_account_id?: string;
    };
    if (!comment_id || !message || !ig_account_id) {
      res.status(400).json({ error: "Campos obrigatórios: comment_id, message, ig_account_id" });
      return;
    }
    try {
      const igConnection = await db.getInstagramConnectionByIgId(ig_account_id);
      if (!igConnection?.accessToken) {
        res.status(404).json({ error: "Instagram connection not found" });
        return;
      }
      const url = `https://graph.facebook.com/v25.0/${comment_id}/replies`;
      const params = new URLSearchParams({ message, access_token: igConnection.accessToken });
      const apiRes = await fetch(`${url}?${params.toString()}`, { method: "POST" });
      const data = await apiRes.json() as Record<string, unknown>;
      if (!apiRes.ok) {
        console.error("[CommentAutomations] post-reply error:", data);
        res.status(apiRes.status).json({ error: data });
        return;
      }
      res.json({ success: true, id: data.id });
    } catch (err) {
      console.error("[CommentAutomations] post-reply error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  // ── n8n: send DM to a commenter ─────────────────────────────────────────
  app.post("/api/automations/send-dm", express.json(), async (req, res) => {
    const apiKey = req.headers["x-api-key"];
    if (!isValidN8nApiKey(apiKey)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { ig_account_id, recipient_id, message, comment_id } = req.body as {
      ig_account_id?: string;
      recipient_id?: string;
      message?: string;
      comment_id?: string;
    };
    if (!ig_account_id || !recipient_id || !message) {
      res.status(400).json({ error: "Campos obrigatórios: ig_account_id, recipient_id, message" });
      return;
    }
    try {
      const automationId = (req.body as { automation_id?: number }).automation_id;
      let igConnection = automationId ? await db.getInstagramConnectionByAutomationId(automationId) : null;
      if (!igConnection) igConnection = await db.getInstagramConnectionByIgId(ig_account_id);
      console.log(`[send-dm] ig_account_id=${ig_account_id}, automation_id=${automationId}, comment_id=${comment_id}, connection_found=${!!igConnection}`);
      if (!igConnection?.accessToken) {
        res.status(404).json({ error: "Instagram connection not found" });
        return;
      }

      // Strategy 1: Instagram Graph API with comment_id as entry point.
      // This opens the DM window via the comment itself — no prior DM history needed.
      if (comment_id && igConnection.instagramAccountId) {
        const igUrl = `https://graph.facebook.com/v25.0/${igConnection.instagramAccountId}/messages`;
        const igBody = JSON.stringify({
          recipient: { comment_id },
          message: { text: message },
        });
        console.log(`[send-dm] trying IG comment entry: ${igUrl} comment_id=${comment_id}`);
        const igRes = await fetch(`${igUrl}?access_token=${encodeURIComponent(igConnection.accessToken)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: igBody,
        });
        const igData = await igRes.json() as Record<string, unknown>;
        if (igRes.ok) {
          console.log(`[send-dm] IG comment entry succeeded`, igData);
          void db.incrementDmsSentCount(automationId ?? 0);
          void queueFollowup(automationId, igConnection.instagramAccountId, recipient_id);
          res.json({ success: true, message_id: igData.message_id, method: "ig_comment" });
          return;
        }
        console.warn(`[send-dm] IG comment entry failed (${igRes.status}):`, JSON.stringify(igData));
      }

      // Strategy 2: Messenger Platform (/{page-id}/messages) — requires prior DM history.
      const pageId = igConnection.facebookPageId;
      const resolvedSenderId = pageId ?? (igConnection.instagramAccountId ?? ig_account_id);
      const url = `https://graph.facebook.com/v25.0/${resolvedSenderId}/messages`;
      const body = JSON.stringify({
        recipient: { id: recipient_id },
        message: { text: message },
        messaging_type: "RESPONSE",
      });
      console.log(`[send-dm] fallback Messenger Platform: ${url}`);
      const apiRes = await fetch(`${url}?access_token=${encodeURIComponent(igConnection.accessToken)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      const data = await apiRes.json() as Record<string, unknown>;
      if (!apiRes.ok) {
        console.error("[CommentAutomations] send-dm error:", JSON.stringify(data));
        res.status(apiRes.status).json({ error: data });
        return;
      }
      void db.incrementDmsSentCount(
        (req.body as { automation_id?: number }).automation_id ?? 0
      );
      void queueFollowup(automationId, igConnection.instagramAccountId ?? ig_account_id, recipient_id);
      res.json({ success: true, message_id: data.message_id });
    } catch (err) {
      console.error("[CommentAutomations] send-dm error:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  // ── n8n: a pessoa respondeu a DM → manda a segunda mensagem ─────────────
  // A primeira DM sai como resposta privada ao comentário; o Instagram só
  // deixa mandar outra mensagem depois que a pessoa responde. O n8n chama este
  // endpoint ao receber o evento "messages" do webhook do Instagram.
  app.post("/api/automations/dm-received", express.json(), async (req, res) => {
    if (!isValidN8nApiKey(req.headers["x-api-key"])) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const { ig_account_id, sender_id, is_echo, text: messageText } = req.body as { ig_account_id?: string; sender_id?: string; is_echo?: boolean; text?: string };
    if (!ig_account_id || !sender_id) {
      res.status(400).json({ error: "Campos obrigatórios: ig_account_id, sender_id" });
      return;
    }
    // Avisa o Direct da plataforma (inclusive ecos: mensagens enviadas pelo celular aparecem na hora).
    notifyInboxActivity(String(ig_account_id)).catch((err) => console.error("[dm-received] aviso do Direct:", err));
    // Mensagens enviadas pela própria conta (eco) não disparam nada.
    if (is_echo || sender_id === ig_account_id) {
      res.json({ sent: false, reason: "echo" });
      return;
    }
    try {
      const pending = await db.getPendingDmFollowup(ig_account_id, sender_id);
      if (!pending) {
        // Fora de uma automação de comentário: respostas automáticas por palavra-chave.
        const auto = await handleIncomingDm({ igAccountId: ig_account_id, senderId: sender_id, text: typeof messageText === "string" ? messageText : "" });
        res.json(auto);
        return;
      }
      const { followup, automation } = pending;
      const text = [automation.dmFollowupMessage, automation.dmLink].filter((t) => t && String(t).trim()).join("\n");
      if (!text) {
        await db.markDmFollowupSent(followup.id);
        res.json({ sent: false, reason: "automation_has_no_followup" });
        return;
      }
      const igConnection = await db.getInstagramConnectionByIgId(ig_account_id);
      if (!igConnection?.accessToken) {
        res.status(404).json({ error: "Instagram connection not found" });
        return;
      }
      // Com token do Facebook (página), a Meta só aceita mensagem enviada pela página,
      // igual ao plano B do send-dm. Sem página, tenta pela conta do Instagram.
      const sender = igConnection.facebookPageId ?? igConnection.instagramAccountId ?? ig_account_id;
      const apiRes = await fetch(`https://graph.facebook.com/v25.0/${sender}/messages?access_token=${encodeURIComponent(igConnection.accessToken)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { id: sender_id }, message: { text }, messaging_type: "RESPONSE" }),
      });
      const data = await apiRes.json() as Record<string, unknown>;
      if (!apiRes.ok) {
        console.error("[dm-received] erro ao enviar a segunda mensagem:", JSON.stringify(data));
        res.status(apiRes.status).json({ sent: false, error: data });
        return;
      }
      await db.markDmFollowupSent(followup.id);
      console.log(`[dm-received] segunda mensagem enviada: automation=${automation.id}, recipient=${sender_id}`);
      res.json({ sent: true, message_id: data.message_id, automationId: automation.id });
    } catch (err) {
      console.error("[dm-received] erro:", err);
      res.status(500).json({ error: "Internal error" });
    }
  });

  // Login unificado com o sistema da Alle (academias parceiras): recebe um JWT em
  // GET /sso?token=…, POST /sso (campo "token" em formulário ou JSON) ou Authorization: Bearer.
  const ssoHandler = async (req: express.Request, res: express.Response) => {
    const page = (status: number, msg: string) =>
      res.status(status).type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Acesso Alle</title><body style="font-family:system-ui;max-width:480px;margin:15vh auto;padding:0 16px;color:#1E0A01"><h2 style="color:#7B2FBE">Não foi possível entrar</h2><p>${msg.replace(/[<>&]/g, "")}</p></body>`);
    const bearer = String(req.headers.authorization ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    const raw = (typeof req.query.token === "string" && req.query.token) || (typeof req.body?.token === "string" && req.body.token) || bearer || "";
    const token = raw.trim();
    if (!token || token.length > 8192) return page(400, "Link de acesso incompleto. Entre de novo pelo sistema da Alle.");
    try {
      const { user, units: allowed, allUnits } = await loginWithAlleToken(token);
      await sdk.issueSessionCookies(req, res, user);
      await db.recordAudit({
        action: "sso.login", actorUserId: user.id, ip: req.ip ?? null, userAgent: String(req.headers["user-agent"] ?? "").slice(0, 255),
        metadata: { unitId: user.unitId, role: user.externalRole, allUnits, units: allowed.map((u) => u.code) },
      });
      res.set("Cache-Control", "no-store");
      res.redirect(302, "/app/unidade");
    } catch (err) {
      if (err instanceof SsoError) return page(401, err.message);
      console.error("[sso] erro no login unificado:", err);
      return page(500, "Erro ao entrar. Tente de novo em instantes.");
    }
  };
  // Mídia kit completo da academia aberta (só o da própria academia).
  app.get("/api/unidade/midia-kit.zip", async (req, res) => {
    let me;
    try { me = await sdk.authenticateRequest(req); } catch { res.status(401).send("Entre de novo."); return; }
    try {
      const out = await buildUnitKitZip(me);
      if (!out) { res.status(404).type("text/plain").send("Mídia kit ainda não disponível."); return; }
      res.set("Content-Type", "application/zip");
      res.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(out.fileName)}`);
      res.set("Cache-Control", "no-store");
      res.send(out.zip);
    } catch (err) {
      console.error("[unidade] erro no zip do mídia kit:", err);
      res.status(500).type("text/plain").send("Erro ao montar o mídia kit.");
    }
  });
  app.get("/sso", ssoHandler);
  app.post("/sso", ssoHandler);
  app.get("/sso/alle", ssoHandler); // apelido antigo

  // Link curto do WhatsApp (ex.: /wa/ane) → link configurado no robô do Direct.
  // Robôs de prévia (Instagram/Facebook/WhatsApp) não contam como clique.
  app.get("/wa/:slug", async (req, res) => {
    try {
      const ua = String(req.headers["user-agent"] ?? "");
      const isBot = /facebookexternalhit|facebot|whatsapp\/|bot\b|crawler|spider|preview/i.test(ua);
      const url = await resolveShortLink(String(req.params.slug).toLowerCase(), !isBot);
      res.set("Cache-Control", "no-store");
      if (!url) {
        res.status(404).type("text/plain").send("Link não encontrado.");
        return;
      }
      res.redirect(302, url);
    } catch (err) {
      console.error("[wa] erro no link curto:", err);
      res.status(500).type("text/plain").send("Erro ao abrir o link.");
    }
  });

  // OAuth callback under /api/oauth/callback
  registerOAuthRoutes(app);
  // Landing page — served at root; all files in landing/ (logo.png, favicon.ico, etc.)
  // are served at root-level URLs so relative paths in the HTML resolve correctly.
  // Desde 14/12/2026 não há mais landing da agência: a raiz (e a antiga /demo) vai direto
  // para o login. Os arquivos da pasta continuam servidos (logo, favicon, logo dos e-mails).
  const landingDir = path.join(process.cwd(), "landing");
  app.get(["/", "/index.html", "/demo", "/demo.html"], (_req, res) => res.redirect(302, "/app/login"));
  app.use(express.static(landingDir, { index: false }));
  app.use("/landing-assets", express.static(landingDir, { index: false }));
  // Renovação de sessão — rota dedicada (o cliente chama ao receber 401).
  // Fora do tRPC para não depender do formato de batch; ainda exige o header CSRF.
  app.post("/api/auth/refresh", csrfGuard(), async (req, res) => {
    const user = await sdk.userFromRefreshToken(req);
    if (!user) {
      sdk.clearSessionCookies(req, res);
      res.status(401).json({ error: "Sessão expirada" });
      return;
    }
    await sdk.issueSessionCookies(req, res, user);
    res.json({ success: true });
  });

  // tRPC API — protegida por CSRF double-submit (todas as mutations passam aqui)
  app.use(
    "/api/trpc",
    csrfGuard(),
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });

  // Cada scheduler abaixo usa acquireSchedulerLock (server/_core/redis.ts)
  // antes de rodar o ciclo — com REDIS_URL configurado, só uma réplica
  // executa por vez, seguro pra múltiplas réplicas. SEM REDIS_URL, o lock
  // vira um no-op (sempre "ganha") e cada réplica roda por conta própria —
  // ou seja, ainda não escale horizontalmente sem o Redis configurado.
  // DISABLE_SCHEDULERS=1: servidor local para testar telas contra o banco
  // compartilhado sem publicar posts, mandar alertas nem derrubar tarefas de
  // agente que estão rodando na produção.
  if (process.env.DISABLE_SCHEDULERS === "1") {
    console.log("[schedulers] desligados (DISABLE_SCHEDULERS=1)");
  } else {
    failStaleRuns().catch((e) => console.warn("[agents] falha ao limpar execuções interrompidas:", e));
    import("../motion/service").then((m) => m.resumeMotionQueue()).catch((e) => console.warn("[motion] falha ao retomar a fila:", e));
    import("../storage").then((m) => m.verifyPublicBaseUrl()).catch((e) => console.warn("[storage] falha ao conferir o domínio dos arquivos:", e));
    startInstagramPostScheduler();
    startNewsDigestScheduler();
    startCommentAlertScheduler();
    startMetricsScheduler();
    startInstagramTokenRefreshScheduler();
  }
  db.migrateNullTrialDates().then(() => {
    console.log("[migrate] trialExpiresAt backfill concluido");
  }).catch((e) => console.warn("[migrate] trialExpiresAt backfill falhou:", e));
  ensureS3CorsConfigured().then((configured) => {
    if (!configured) {
      console.warn(
        "[S3] CORS não pôde ser configurado automaticamente.\n" +
        "  → Acesse AWS Console > S3 > <seu bucket> > Permissions > CORS e adicione:\n" +
        '  [{"AllowedHeaders":["*"],"AllowedMethods":["GET","HEAD","PUT"],"AllowedOrigins":["*"],"ExposeHeaders":["Content-Length","Content-Range","ETag"],"MaxAgeSeconds":3600}]'
      );
    }
  });
}

startServer().catch(console.error);
