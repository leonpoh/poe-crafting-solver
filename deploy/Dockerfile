# The whole site in two images, built from this repo (build context: the repo root).
#
#   app — the solve server (server/solveServer.mjs) with its warm workers. It keeps the dev dependencies:
#         the solver is TypeScript loaded through Vite at runtime (server/solveJob.mjs).
#   web — Caddy, serving the built pages with HTTPS and passing /api/solve to the app.
#
# Prices are refreshed from poe.ninja while building, so every rebuild (deploy/update.sh, every 12 hours) ships
# today's sheet; if poe.ninja is down the sheet in the repo is kept.

FROM node:24-slim AS app
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG REFRESH_PRICES=1
# Error reports from players' browsers (public by design, src/lib/sentry.ts): none unless set at build time.
ARG VITE_SENTRY_DSN=
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
RUN if [ "$REFRESH_PRICES" = "1" ]; then npm run update-prices || echo "price refresh failed: keeping the sheet in the repo"; fi
RUN npm run build
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
CMD ["node", "server/solveServer.mjs"]

FROM caddy:2.10-alpine AS web
COPY --from=app /app/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/web-start.sh /web-start.sh
CMD ["sh", "/web-start.sh"]
