FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS base
WORKDIR /app

FROM base AS dependencies
COPY package.json package-lock.json ./
COPY client/package.json ./client/
COPY server/package.json ./server/

FROM dependencies AS build
RUN npm ci --no-audit --no-fund
COPY client ./client
RUN npm run build

FROM dependencies AS server-dependencies
RUN npm ci --workspace server --omit=dev --ignore-scripts --no-audit --no-fund \
    && mkdir -p server/node_modules

FROM base AS runtime
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
        /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production
ENV PORT=5000
LABEL org.opencontainers.image.source="https://github.com/dipankarchettri/PACT"
COPY --from=server-dependencies /app/node_modules ./node_modules
COPY --from=server-dependencies /app/server/node_modules ./server/node_modules
COPY --from=build /app/client/dist ./client/dist
COPY server/package.json server/app.js server/server.js ./server/
COPY server/middleware ./server/middleware
COPY server/models ./server/models
COPY server/routes ./server/routes
COPY server/services ./server/services
COPY server/workers ./server/workers
WORKDIR /app/server
USER node
EXPOSE 5000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"
CMD ["node", "server.js"]
