# Stage 1: Install full dependencies (copy Prisma schema/config first so postinstall prisma generate succeeds)
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci

# Stage 2: Install isolated runtime migration & seed CLI tools matching pinned versions
FROM node:22-alpine AS cli-tools
RUN apk add --no-cache libc6-compat openssl
WORKDIR /opt/prisma-cli
COPY package.json /tmp/app-package.json
RUN PRISMA_VER="$(node -p "require('/tmp/app-package.json').devDependencies.prisma.replace(/^[^0-9]*/, '')")" \
 && TSX_VER="$(node -p "require('/tmp/app-package.json').devDependencies.tsx.replace(/^[^0-9]*/, '')")" \
 && BCRYPT_VER="$(node -p "require('/tmp/app-package.json').dependencies.bcryptjs.replace(/^[^0-9]*/, '')")" \
 && npm init -y >/dev/null 2>&1 \
 && npm install --no-audit --no-fund "prisma@${PRISMA_VER}" "tsx@${TSX_VER}" "bcryptjs@${BCRYPT_VER}" \
 && rm -f package.json package-lock.json /tmp/app-package.json

# Stage 3: Build Next.js standalone bundle and compile idempotent seed script
FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT_STANDALONE=true \
    DATABASE_URL="postgresql://build:build@localhost:5432/pathfinder" \
    DIRECT_URL="postgresql://build:build@localhost:5432/pathfinder" \
    JWT_SECRET="docker-build-only-placeholder-secret-32chars"

RUN npx prisma generate \
 && npm run build \
 && ./node_modules/.bin/esbuild prisma/seed.ts --bundle --platform=node --format=cjs --outfile=prisma/seed.cjs --external:@prisma/client

# Stage 4: Minimal non-root production runner
FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PATH="/opt/prisma-cli/node_modules/.bin:${PATH}" \
    NODE_PATH="/app/node_modules:/opt/prisma-cli/node_modules"

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

COPY --from=cli-tools /opt/prisma-cli /opt/prisma-cli
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=nextjs:nodejs /app/docker-entrypoint.sh ./docker-entrypoint.sh

# Ensure prisma.config.ts resolves "prisma/config" cleanly from /app/node_modules
RUN mkdir -p /app/node_modules \
 && ln -sf /opt/prisma-cli/node_modules/prisma /app/node_modules/prisma \
 && sed -i 's/\r$//' /app/docker-entrypoint.sh \
 && chmod +x /app/docker-entrypoint.sh \
 && chown -R nextjs:nodejs /app /opt/prisma-cli

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
