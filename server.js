// Server ghép cặp ngẫu nhiên + chuyển tín hiệu WebRTC
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(__dirname + '/public'));

// Cấu hình STUN/TURN cho trình duyệt. TURN lấy từ biến môi trường (vd. tài khoản Metered free):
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

const waiting = [];            // danh sách socket đang chờ ghép
const partnerOf = new Map();   // socket.id -> socket.id của người kia
const likes = new Map();       // socket.id -> đã tim người hiện tại chưa

const GENDERS = ['nam', 'nu', 'khac'];
const REGIONS = ['bac', 'trung', 'nam'];

function clampAge(v, def) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(99, Math.max(18, n)) : def;
}
function cleanList(list, allowed) {
  return Array.isArray(list) ? list.filter(x => allowed.includes(x)) : [];
}
function cleanProfile(p = {}) {
  const loc = p.loc && Number.isFinite(+p.loc.lat) && Number.isFinite(+p.loc.lng)
    ? { lat: +p.loc.lat, lng: +p.loc.lng } : null;
  const f = p.filter || {};
  let ageMin = clampAge(f.ageMin, 18), ageMax = clampAge(f.ageMax, 99);
  if (ageMin > ageMax) [ageMin, ageMax] = [ageMax, ageMin];
  return {
    name: String(p.name || 'Người lạ').slice(0, 30),
    contact: String(p.contact || '').slice(0, 100),
    age: clampAge(p.age, null),
    gender: GENDERS.includes(p.gender) ? p.gender : null,
    region: REGIONS.includes(p.region) ? p.region : null,
    loc,
    filter: {
      genders: cleanList(f.genders, GENDERS),   // rỗng = ai cũng được
      regions: cleanList(f.regions, REGIONS),
      ageMin, ageMax,
      maxKm: Math.max(0, Math.min(5000, parseInt(f.maxKm, 10) || 0)), // 0 = không giới hạn
    },
  };
}

function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// "a" có chấp nhận "b" theo bộ lọc của a không
function accepts(a, b) {
  const f = a.filter;
  if (f.genders.length && !f.genders.includes(b.gender)) return false;
  if (f.regions.length && !f.regions.includes(b.region)) return false;
  if (b.age == null || b.age < f.ageMin || b.age > f.ageMax) return false;
  if (f.maxKm) {
    if (!a.loc || !b.loc) return false;
    if (distanceKm(a.loc, b.loc) > f.maxKm) return false;
  }
  return true;
}

function publicInfo(p, viewer) {
  const info = { name: p.name, age: p.age, gender: p.gender, region: p.region };
  if (p.loc && viewer.loc) info.km = Math.round(distanceKm(p.loc, viewer.loc));
  return info;
}

function leave(socket, notify = true) {
  const i = waiting.indexOf(socket);
  if (i >= 0) waiting.splice(i, 1);
  const pid = partnerOf.get(socket.id);
  if (pid) {
    partnerOf.delete(socket.id);
    partnerOf.delete(pid);
    likes.delete(socket.id);
    likes.delete(pid);
    if (notify) io.to(pid).emit('partner-left');
  }
}

function findPartner(socket) {
  leave(socket);
  const me = socket.data.profile;
  const idx = waiting.findIndex(o =>
    o.connected && o !== socket &&
    accepts(me, o.data.profile) && accepts(o.data.profile, me));
  if (idx >= 0) {
    const other = waiting.splice(idx, 1)[0];
    partnerOf.set(socket.id, other.id);
    partnerOf.set(other.id, socket.id);
    // người vào sau sẽ tạo offer
    other.emit('matched', { initiator: false, info: publicInfo(me, other.data.profile) });
    socket.emit('matched', { initiator: true, info: publicInfo(other.data.profile, me) });
  } else {
    waiting.push(socket);
    socket.emit('waiting', { online: io.engine.clientsCount });
  }
}

io.on('connection', (socket) => {
  socket.data.profile = cleanProfile();

  socket.on('find', (profile) => {
    socket.data.profile = cleanProfile(profile);
    findPartner(socket);
  });

  socket.on('signal', (data) => {
    const pid = partnerOf.get(socket.id);
    if (pid) io.to(pid).emit('signal', data);
  });

  socket.on('chat', (text) => {
    const pid = partnerOf.get(socket.id);
    if (pid && typeof text === 'string') io.to(pid).emit('chat', text.slice(0, 500));
  });

  socket.on('like', () => {
    const pid = partnerOf.get(socket.id);
    if (!pid) return;
    likes.set(socket.id, true);
    io.to(pid).emit('partner-liked');
    if (likes.get(pid)) {
      const a = socket.data.profile, b = io.sockets.sockets.get(pid).data.profile;
      socket.emit('mutual', { name: b.name, contact: b.contact });
      io.to(pid).emit('mutual', { name: a.name, contact: a.contact });
    }
  });

  socket.on('next', () => findPartner(socket));
  socket.on('stop', () => leave(socket));
  socket.on('disconnect', () => leave(socket));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Đang chạy tại http://localhost:' + PORT));
