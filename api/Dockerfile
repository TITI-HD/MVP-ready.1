# ═══════════════════════════════════════════════════════════════
#  Multi-stage build  –  image finale ~150MB au lieu de ~1GB
# ═══════════════════════════════════════════════════════════════

# ── Stage 1 : Dépendances ──────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ── Stage 2 : Build ───────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build 2>/dev/null || true   # Optionnel si tu utilises TypeScript

# ── Stage 3 : Production ──────────────────────────────────────
FROM node:20-alpine AS production

# Sécurité : utilisateur non-root
RUN addgroup -g 1001 -S nodejs && \
    adduser  -S nodeapp -u 1001 -G nodejs

WORKDIR /app

# Copier uniquement le nécessaire
COPY --from=deps    --chown=nodeapp:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nodeapp:nodejs /app/src          ./src
COPY --from=builder --chown=nodeapp:nodejs /app/package.json ./

USER nodeapp

EXPOSE 3000

# Graceful shutdown supporté
CMD ["node", "--max-old-space-size=512", "src/index.js"]
