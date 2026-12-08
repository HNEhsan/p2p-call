FROM node:18-alpine

WORKDIR /app

# کپی فایل‌ها
COPY package*.json ./
COPY index.html ./
COPY server.js ./

# نصب dependencies
RUN npm install express peer

# ایجاد SSL certificate
RUN apk add --no-cache openssl && \
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
    -keyout /app/key.pem \
    -out /app/cert.pem \
    -subj "/C=US/ST=State/L=City/O=Organization/CN=localhost"

EXPOSE 3000 9000

CMD ["node", "server.js"]