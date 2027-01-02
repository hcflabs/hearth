# syntax=docker/dockerfile:1.29.0
#
# Hearth production image.
#
# Build from a clean checkout at the repository root:
#
#   docker build -t hearth:dev .
#
# The build needs no secrets or local .env file. Dummy build-time values are
# used only so module-level configuration validation can run during
# `next build`; runtime configuration comes from the container environment.
#
# Run (with a reachable Postgres database) or use `docker compose up --build`:
#
#   docker run --rm -p 3000:3000 \
#     -e DATABASE_URL="postgresql://hearth:<password>@db:5432/hearth" \
#     -e BETTER_AUTH_SECRET="$(openssl rand -hex 32)" \
#     -e BETTER_AUTH_URL="http://localhost:3000" \
#     -e APP_URL="http://localhost:3000" \
#     -v hearth-uploads:/data/uploads \
#     hearth:dev
#
# The runtime image contains only the traced production dependencies, the
# compiled Next.js standalone server, migrations, and static assets. It runs
# as the unprivileged `hearth` user (UID 1001).

# ---- deps: install exact locked dependencies for the build -------------------
FROM node:22.24-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
# Corepack activates the exact pnpm version pinned in package.json's
# packageManager field; no prompt when it downloads that version.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store
# pnpm links top-level dependencies into node_modules/.pnpm; dereference the
# one package the runtime stage copies directly so the copy is self-contained.
RUN mkdir -p /app/drizzle-orm-pkg && cp -RL /app/node_modules/drizzle-orm/. /app/drizzle-orm-pkg/

# ---- builder: compile the Next.js app ----------------------------------------
FROM node:22.24-alpine AS builder
WORKDIR /app
RUN apk add --no-cache libc6-compat
ENV NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# Placeholder values so module-level config validation can run during build.
# They are build-time only; real values arrive from the container environment.
ENV DATABASE_URL=postgresql://hearth:build@localhost:5432/hearth \
    BETTER_AUTH_SECRET=build-only-secret-build-only-secret-0000 \
    BETTER_AUTH_URL=http://localhost:3000 \
    APP_URL=http://localhost:3000 \
    UPLOAD_DIR=/data/uploads
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN corepack enable \
    && pnpm run build

# ---- runner: minimal production image ----------------------------------------
FROM node:22.24-alpine AS runner
WORKDIR /app
RUN apk upgrade --no-cache \
  && apk add --no-cache libc6-compat \
  && addgroup --system --gid 1001 hearth \
  && adduser --system --uid 1001 --ingroup hearth --home /app hearth \
  && mkdir -p /data/uploads \
  && chown -R hearth:hearth /app /data/uploads
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    UPLOAD_DIR=/data/uploads
COPY --from=builder --chown=hearth:hearth /app/.next/standalone ./
COPY --from=builder --chown=hearth:hearth /app/.next/static ./.next/static
# Next bundles drizzle-orm into the server chunks; the standalone migration
# runner imports it directly, so copy the package from the build deps stage.
COPY --from=deps --chown=hearth:hearth /app/drizzle-orm-pkg ./node_modules/drizzle-orm
COPY --from=builder --chown=hearth:hearth /app/public ./public
COPY --from=builder --chown=hearth:hearth /app/drizzle ./drizzle
COPY --chown=hearth:hearth src/server/db/migrate.ts ./src/server/db/migrate.ts
COPY --chown=hearth:hearth docker/entrypoint.sh ./docker/entrypoint.sh
RUN chmod +x ./docker/entrypoint.sh
USER 1001:1001
EXPOSE 3000
VOLUME ["/data/uploads"]
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=6 \
  CMD ["sh", "-c", "wget -qO- \"http://127.0.0.1:${PORT}/api/health\" >/dev/null || exit 1"]
# Apply pending Drizzle migrations, then start the standalone server.
ENTRYPOINT ["./docker/entrypoint.sh"]
CMD ["node", "server.js"]
