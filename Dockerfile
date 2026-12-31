# syntax=docker/dockerfile:1

# ---- deps: install exact locked dependencies ---------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- builder: compile the Next.js app ----------------------------------------
FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache libc6-compat
ENV NEXT_TELEMETRY_DISABLED=1
# Placeholder values so module-level config validation can run during build.
# They are build-time only; real values arrive from the container environment.
ENV DATABASE_URL=postgresql://hearth:build@localhost:5432/hearth \
    BETTER_AUTH_SECRET=build-only-secret-build-only-secret-0000 \
    BETTER_AUTH_URL=http://localhost:3000 \
    APP_URL=http://localhost:3000 \
    UPLOAD_DIR=/data/uploads
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- runner: minimal production image ----------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app
RUN apk add --no-cache libc6-compat \
  && addgroup --system --gid 1001 hearth \
  && adduser --system --uid 1001 --ingroup hearth --home /app hearth \
  && mkdir -p /data/uploads \
  && chown -R hearth:hearth /app /data/uploads
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    UPLOAD_DIR=/data/uploads
COPY --from=deps --chown=hearth:hearth /app/node_modules ./node_modules
COPY --from=builder --chown=hearth:hearth /app/.next ./.next
COPY --chown=hearth:hearth package.json package-lock.json tsconfig.json drizzle.config.ts ./
COPY --chown=hearth:hearth drizzle ./drizzle
COPY --chown=hearth:hearth src/server/db/migrate.ts ./src/server/db/migrate.ts
COPY --chown=hearth:hearth docker/entrypoint.sh ./docker/entrypoint.sh
RUN chmod +x ./docker/entrypoint.sh
USER hearth
EXPOSE 3000
VOLUME ["/data/uploads"]
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=6 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1
# Apply pending Drizzle migrations, then start the server.
ENTRYPOINT ["./docker/entrypoint.sh"]
CMD ["npm", "start"]
