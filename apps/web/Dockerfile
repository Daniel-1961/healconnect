# syntax=docker/dockerfile:1.7
# HealConnect web (Prompt 25). In production the same build is served from S3 + CloudFront; this image is for staging.
#   docker build -f apps/web/Dockerfile --build-arg VITE_API_URL=https://staging-api.healconnect.et -t healconnect-web .
FROM node:22-alpine AS build
ENV HUSKY=0 CI=1
ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}
# Where staff are sent to sign in (the admin console), for example https://staging-admin.healconnect.et
ARG VITE_ADMIN_URL
ENV VITE_ADMIN_URL=${VITE_ADMIN_URL}
# "true" only for builds that talk to an API with PAYMENT_PROVIDER=mock (adds the /pay/mock test checkout)
ARG VITE_MOCK_PAYMENTS=false
ENV VITE_MOCK_PAYMENTS=${VITE_MOCK_PAYMENTS}
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter @healconnect/web...
COPY packages packages
COPY apps/web apps/web
RUN pnpm --filter @healconnect/web build

FROM nginx:1.27-alpine
ENV API_ORIGIN=https://api.healconnect.et API_WS_ORIGIN=wss://api.healconnect.et LIVEKIT_ORIGIN=wss://live.healconnect.et
COPY infra/nginx/spa.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
