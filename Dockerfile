# Image Docker optionnelle — Frontend SPA & Proxy Express (port 3000)
FROM node:22-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY . .
RUN npm run build

FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY --from=builder /app/dist ./dist
COPY server.ts tsconfig.json ./
RUN npm install --no-save tsx

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
