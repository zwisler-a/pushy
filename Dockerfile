# Web app (React + Vite)
FROM node:26-alpine AS client
WORKDIR /app
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN npm run build

# Server (Express, node:sqlite, firebase-admin)
FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server/*.js ./
COPY --from=client /app/dist ./public
RUN mkdir -p data
VOLUME /app/data
EXPOSE 3000
CMD ["node", "index.js"]
