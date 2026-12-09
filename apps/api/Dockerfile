# syntax=docker/dockerfile:1.7
# HealConnect API (Prompt 25). Build from the repo root:  docker build -f apps/api/Dockerfile -t healconnect-api .
FROM node:22-alpine AS build
ENV HUSKY=0 CI=1
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @healconnect/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @healconnect/api build \
 && pnpm --filter @healconnect/api deploy --prod --legacy /out

FROM node:22-alpine
# Amazon RDS certificate authorities: the database connection is TLS with certificate checks
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_ENV=production MIGRATIONS_DIR=/app/drizzle PORT=4000 NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/api/dist ./dist
COPY --from=build --chown=node:node /repo/apps/api/drizzle ./drizzle
COPY --from=build --chown=node:node /repo/apps/api/package.json ./package.json
# Local file storage (STORAGE_DRIVER=local) writes here; mount a volume on it to keep uploads
RUN mkdir -p uploads-dev && chown node:node uploads-dev
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4000/health >/dev/null || exit 1
# Same image runs the API (default), the worker (node dist/worker.js), migrations (node dist/migrate.js)
# and, outside production, the demo seed (node dist/seed.js)
CMD ["node", "--enable-source-maps", "dist/index.js"]
