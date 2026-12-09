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
USER node
EXPOSE 3000
# Apply database migrations, then serve.
CMD ["sh", "-c", "node scripts/migrate.mjs && exec node_modules/.bin/next start -p 3000 -H 0.0.0.0"]
