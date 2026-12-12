# Production image (ADR 0049): one process serves /api and the built SPA on one origin. Provider-neutral: any container host
# that provides a port and env variables can run it. Migrations do not run here, but separately with dbmate as app_migrator
# (framework §6). Build: `docker build -t <app> .`; check: scripts/check-image.sh <image> (also in CI).
# Base image on digest, equal to the runner in compose.yaml; Renovate updates both.
ARG NODE_IMAGE=node:26.13.1-bookworm-slim@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9

FROM ${NODE_IMAGE} AS pnpm
WORKDIR /app
# The same pnpm as packageManager in package.json (test/scripts/dockerfile.test.ts guards that, as it does Node and the digest).
RUN npm install --global --no-fund --no-audit pnpm@12.27.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM pnpm AS build
RUN pnpm install --frozen-lockfile
COPY . .
# Only the SPA; typecheck, lint and tests run in CI before the image.
RUN pnpm exec vite build

FROM pnpm AS prod-deps
RUN pnpm install --frozen-lockfile --prod

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=8080 \
    WEB_DIR=/app/dist/web
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
# Node runs the TypeScript directly (type stripping, like pnpm dev); only the server side, no tests or web.
COPY src/api ./src/api
COPY src/core/api ./src/core/api
COPY src/core/shared ./src/core/shared
COPY src/shared ./src/shared
COPY --from=build /app/dist/web ./dist/web
# The commit of the build (spec release-versie): `docker build --build-arg BUILD_SHA=<sha>`; GET /api/health shows it. After the
# COPY steps, so that another SHA does not invalidate the layers above. Empty without build-arg: then health shows no build.
ARG BUILD_SHA
ENV BUILD_SHA=${BUILD_SHA}
# Not as root (framework §6); the files stay owned by root, so the app cannot change itself.
USER node
EXPOSE 8080
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.API_PORT ?? '8080') + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/api/server.ts"]
