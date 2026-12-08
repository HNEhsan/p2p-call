const https = require('https');
const express = require('express');
const { ExpressPeerServer } = require('peer');
const fs = require('fs');
const path = require('path');

const app = express();

// SSL options
const options = {
    key: fs.readFileSync(path.join(__dirname, 'key.pem')),
    cert: fs.readFileSync(path.join(__dirname, 'cert.pem')),
    rejectUnauthorized: false
};

const server = https.createServer(options, app);

// PeerJS server روی پورت 8099
const peerServer = ExpressPeerServer(server, {
    debug: 3,
    path: '/peerjs',
    port: process.env.PEERJS_PORT || 8099
});

app.use('/peerjs', peerServer);
app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// هندلینگ خطاهای PeerJS
peerServer.on('connection', (client) => {
    console.log('✅ Client connected:', client.getId());
});

peerServer.on('disconnect', (client) => {
    console.log('❌ Client disconnected:', client.getId());
});

peerServer.on('error', (error) => {
    console.error('❌ PeerJS error:', error);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ HTTPS Server running on https://0.0.0.0:${PORT}`);
    console.log(`✅ PeerJS server running on port ${process.env.PEERJS_PORT || 8099}`);
    console.log(`✅ Open https://localhost:${PORT} in your browser`);
});