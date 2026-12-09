# Utsav Entry production image (works on x86 and Oracle Ampere ARM)
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx next build && npm prune --omit=dev

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY package.json package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY next.config.mjs ./
COPY db ./db
COPY scripts ./scripts
# Shared with Caddy, which serves the static files (JS, CSS, fonts) itself so Node is free for check-ins and scans.
RUN mkdir -p /static-out && chown node:node /static-out
USER node
EXPOSE 3000
# Hand static files to Caddy, apply database migrations, then serve (see scripts/start.sh).
CMD ["sh", "scripts/start.sh"]
