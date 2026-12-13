FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY client/package.json ./client/
COPY server/package.json ./server/
RUN npm install --no-audit --no-fund

COPY client ./client
COPY server ./server
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=7860

RUN adduser -D -u 1000 user

COPY --from=builder --chown=user:user /app/package.json ./
COPY --from=builder --chown=user:user /app/node_modules ./node_modules
COPY --from=builder --chown=user:user /app/server/package.json ./server/
COPY --from=builder --chown=user:user /app/server/dist ./server/dist
COPY --from=builder --chown=user:user /app/client/dist ./client/dist

RUN chown -R user:user /app
USER user

EXPOSE 7860
CMD ["node", "server/dist/src/index.js"]
