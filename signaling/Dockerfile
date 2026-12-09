# Dockerfile.signaling
FROM oven/bun:1-alpine AS runner
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY signaling ./signaling

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001
CMD ["bun", "run", "signaling/server.ts"]
