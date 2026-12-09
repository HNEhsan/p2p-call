'use strict';

const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const compression = require('compression');
const express = require('express');
const { ExpressPeerServer } = require('peer');

// Optional .env next to this file; real environment variables take precedence.
const ENV_FILE = path.join(__dirname, '.env');
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const PORT = Number(process.env.PORT) || 3000;
const CERT_DIR = process.env.CERT_DIR || path.join(__dirname, 'certs');
const PUBLIC_DIR = path.join(__dirname, 'public');
const PEERJS_CLIENT = path.join(path.dirname(require.resolve('peerjs/package.json')), 'dist', 'peerjs.min.js');

const app = express();
const server = https.createServer(
    {
        key: fs.readFileSync(path.join(CERT_DIR, 'key.pem')),
        cert: fs.readFileSync(path.join(CERT_DIR, 'cert.pem')),
    },
    app,
);

app.disable('x-powered-by');
app.use(compression());
app.use((req, res, next) => {
    res.set({
        'Content-Security-Policy':
            "default-src 'self'; connect-src 'self' wss:; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
    });
    next();
});

// Only public/ is exposed, so certificates and server code are never downloadable.
app.use(express.static(PUBLIC_DIR));
app.get('/vendor/peerjs.min.js', (req, res) => res.sendFile(PEERJS_CLIENT, { maxAge: '7d' }));

// Signaling shares the HTTPS port: wss://host:PORT/peerjs
const peerServer = ExpressPeerServer(server, { path: '/' });
peerServer.on('connection', (client) => console.log('client connected:', client.getId()));
peerServer.on('disconnect', (client) => console.log('client disconnected:', client.getId()));
peerServer.on('error', (error) => console.error('peer server error:', error));
app.use('/peerjs', peerServer);

server.listen(PORT, '0.0.0.0', () => console.log(`https://localhost:${PORT}`));
