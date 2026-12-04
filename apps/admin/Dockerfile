# syntax=docker/dockerfile:1.7
# HealConnect admin (Prompt 25). In production the same build is served from S3 + CloudFront; this image is for staging.
#   docker build -f apps/admin/Dockerfile --build-arg VITE_API_URL=https://staging-api.healconnect.et -t healconnect-admin .
FROM node:22-alpine AS build
ENV HUSKY=0 CI=1
ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/admin/package.json apps/admin/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter @healconnect/admin...
COPY packages packages
COPY apps/admin apps/admin
RUN pnpm --filter @healconnect/admin build

FROM nginx:1.27-alpine
ENV API_ORIGIN=https://api.healconnect.et API_WS_ORIGIN=wss://api.healconnect.et LIVEKIT_ORIGIN=wss://live.healconnect.et
COPY infra/nginx/spa.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/admin/dist /usr/share/nginx/html
EXPOSE 8080
