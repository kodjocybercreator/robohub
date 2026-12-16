# API image for the ROBOHUB backend.
#
#   docker build -t robohub-api .
#   docker run --rm -p 127.0.0.1:8787:8787 \
#     -e DATABASE_URL=postgresql://user:pass@host:5432/db robohub-api
#
# `docker compose up` uses this image for both the API and the web dev server
# (see compose.yaml at the repository root).
#
# The whole app is copied because the API bundle reaches into `src/store` and
# `src/services` (that is the point of Stage C). `scripts/bundle-api.mjs`
# produces `server-dist/app.js` and `server-dist/serve.js`; the second one is
# the local listening server. Dev dependencies stay installed so the image can
# also run `scripts/seed-db.ts` through `tsx` (see the README).
FROM node:24-alpine

WORKDIR /app

# Dependencies first: this layer is cached until package*.json changes.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Same bundle Vercel runs. Needs no database, so it fails fast on bad code.
RUN node scripts/bundle-api.mjs

# Loopback inside the container; the host mapping decides what is exposed.
ENV HOST=0.0.0.0
ENV PORT=8787
EXPOSE 8787

CMD ["node", "server-dist/serve.js"]
