# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app
RUN corepack enable

# ─── Limites do build ──────────────────────────────────────────────────────────
# O build roda no mesmo servidor do Easypanel que já serve a plataforma. Sem limite,
# o pnpm, o Vite/Rollup (Node), o esbuild (Go) e o Tailwind/Lightning CSS (Rust)
# abrem uma thread por núcleo e derrubam o app no ar durante o deploy.
# Ajuste no Easypanel em Build Args: BUILD_CPUS (núcleos) e BUILD_MEMORY_MB (heap do Node).
FROM base AS build-limits
ARG BUILD_CPUS=2
ARG BUILD_MEMORY_MB=2048
# Node: heap máximo e pool de threads do libuv (leitura de arquivos, zlib, crypto).
ENV NODE_OPTIONS=--max-old-space-size=${BUILD_MEMORY_MB}
ENV UV_THREADPOOL_SIZE=${BUILD_CPUS}
# esbuild (Go) e Tailwind v4 / Lightning CSS (Rust, rayon).
ENV GOMAXPROCS=${BUILD_CPUS}
ENV RAYON_NUM_THREADS=${BUILD_CPUS}
# Rollup (vite.config.ts): quantos arquivos abre ao mesmo tempo (padrão dele: 1000).
ENV BUILD_MAX_PARALLEL_FILE_OPS=20
# pnpm (flags do "pnpm install" abaixo): scripts de instalação em paralelo e downloads simultâneos.
ENV BUILD_CPUS=${BUILD_CPUS}
# As variáveis acima só diminuem pools de threads; o V8 (compilação e GC) ainda abre uma thread
# por núcleo. A trava de verdade é o "limitado": prende o comando a BUILD_CPUS núcleos (taskset,
# e o Node/esbuild/Rust passam a enxergar só esses núcleos) e baixa a prioridade (nice), para o
# app no ar sempre ganhar a CPU durante o deploy.
RUN printf '#!/bin/sh\nexec nice -n 15 taskset -c "0-$((${BUILD_CPUS:-2} - 1))" "$@"\n' > /usr/local/bin/limitado && chmod +x /usr/local/bin/limitado

FROM build-limits AS deps
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
RUN limitado pnpm install --frozen-lockfile --child-concurrency=${BUILD_CPUS} --network-concurrency=8

FROM deps AS build
ARG VITE_APP_ID
ARG VITE_OAUTH_PORTAL_URL
ARG VITE_ANALYTICS_ENDPOINT
ARG VITE_ANALYTICS_WEBSITE_ID
ENV VITE_APP_ID=$VITE_APP_ID
ENV VITE_OAUTH_PORTAL_URL=$VITE_OAUTH_PORTAL_URL
ENV VITE_ANALYTICS_ENDPOINT=$VITE_ANALYTICS_ENDPOINT
ENV VITE_ANALYTICS_WEBSITE_ID=$VITE_ANALYTICS_WEBSITE_ID
COPY . .
RUN limitado pnpm build

# Dependências de produção: tira as de desenvolvimento da instalação que já existe, em vez de
# uma segunda instalação completa (que o BuildKit rodava ao mesmo tempo que a primeira).
FROM deps AS prod-deps
ENV NODE_ENV=production
RUN limitado pnpm prune --prod --ignore-scripts

# A imagem final parte de "base", sem os limites do build: o app usa a máquina inteira.
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3000

# python3 roda as ferramentas das skills dos agentes (server/agents/skills/*/*.py, só biblioteca padrão).
# ffmpeg edita os vídeos do agente de vídeo para Reels (server/agents/video/reelsEdit.ts).
RUN apt-get update && apt-get install -y --no-install-recommends python3 ffmpeg && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# onnxruntime (recorte da pessoa na edição para Reels): só o binário Linux é usado.
RUN rm -rf node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v3/darwin node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v3/win32 node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v3/linux/arm64
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/landing ./landing
COPY --from=build --chown=node:node /app/server/agents/skills ./server/agents/skills
# Fontes e logos usados pelos agentes para renderizar as artes (server/agents/design/render.ts).
COPY --from=build --chown=node:node /app/server/agents/design/fonts ./server/agents/design/fonts
COPY --from=build --chown=node:node /app/server/agents/design/assets ./server/agents/design/assets
# Transições usadas na edição para Reels.
COPY --from=build --chown=node:node /app/server/agents/video/assets ./server/agents/video/assets

# Os COPY acima já usam --chown. Um chown -R aqui reescreveria todo o node_modules
# numa camada nova (lento e pesado; derrubava o build no Easypanel).
RUN mkdir -p uploads && chown node:node /app /app/uploads

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["node", "scripts/docker-entrypoint.mjs"]
CMD ["node", "dist/index.js"]
