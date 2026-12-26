const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { openDb } = require('./db');
const { makeUsers } = require('./users');
const { makeApi } = require('./api');
const { makeLive } = require('./live');

async function createApp({ databaseUrl, dataDir, config } = {}) {
  const db = await openDb({ url: databaseUrl, dir: dataDir });
  const users = makeUsers(db);
  const app = express();
  app.set('trust proxy', 1); // sau proxy https của Render
  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });
  const live = makeLive(io, { db, users, config });

  // STUN/TURN cho trình duyệt. TURN lấy từ biến môi trường, vd. tài khoản Metered:
  // TURN_URLS="turn:a.relay.metered.ca:80,turns:a.relay.metered.ca:443?transport=tcp" TURN_USERNAME=... TURN_CREDENTIAL=...
  app.get('/ice-config', (req, res) => {
    const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    if (process.env.TURN_URLS) {
      iceServers.push({
        urls: process.env.TURN_URLS.split(',').map(s => s.trim()).filter(Boolean),
        username: process.env.TURN_USERNAME,
        credential: process.env.TURN_CREDENTIAL,
      });
    }
    res.json({ iceServers });
  });
  app.use('/api', makeApi({ db, users, live }));

  const root = path.join(__dirname, '..');
  app.use('/fonts/baloo', express.static(path.join(root, 'node_modules/@fontsource-variable/baloo-2'), { maxAge: '7d' }));
  app.use('/fonts/bevn', express.static(path.join(root, 'node_modules/@fontsource/be-vietnam-pro'), { maxAge: '7d' }));
  app.use(express.static(path.join(root, 'public')));

  return { server, io, db, close: async () => { await io.close(); await db.close(); } };
}

module.exports = { createApp };
