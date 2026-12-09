FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src ./src
COPY public ./public
RUN npm run build:css

FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production CERT_DIR=/app/certs
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js docker-entrypoint.sh ./
COPY --from=build /app/public ./public
RUN mkdir certs && chown node:node certs
USER node
EXPOSE 3000
ENTRYPOINT ["sh", "docker-entrypoint.sh"]
CMD ["node", "server.js"]
