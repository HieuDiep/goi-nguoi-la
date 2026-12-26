// Phần thời gian thực: ghép ẩn danh, gọi bạn bè, phòng nói chuyện, chuyển tín hiệu WebRTC
const crypto = require('crypto');
const { publicUser, friendUser, ageOf, text, GENDERS, REGIONS } = require('./users');
const { readToken, limiter } = require('./api');

const DEFAULTS = {
  limits: { text: 3 * 60e3, voice: 7 * 60e3, video: 7 * 60e3 }, // thời gian mỗi lượt ghép
  cooldownMs: 20e3,   // không ghép lại ngay với người vừa gặp
  ringMs: 30e3,
  roomSize: 8,        // mỗi máy nối trực tiếp với mọi người trong phòng nên không nên quá đông
};

const clampAge = (v, def) => (Number.isFinite(parseInt(v, 10)) ? Math.min(99, Math.max(18, parseInt(v, 10))) : def);
const cleanList = (list, allowed) => (Array.isArray(list) ? allowed.filter(x => list.includes(x)) : []);
function cleanFilter(f) {
  f = f || {};
  let ageMin = clampAge(f.ageMin, 18), ageMax = clampAge(f.ageMax, 99);
  if (ageMin > ageMax) [ageMin, ageMax] = [ageMax, ageMin];
  return {
    genders: cleanList(f.genders, GENDERS), regions: cleanList(f.regions, REGIONS), // rỗng = ai cũng được
    ageMin, ageMax, maxKm: Math.max(0, Math.min(5000, parseInt(f.maxKm, 10) || 0)),  // 0 = không giới hạn
  };
}
const cleanLoc = (l) => (l && Number.isFinite(+l.lat) && Number.isFinite(+l.lng) ? { lat: +l.lat, lng: +l.lng } : null);

function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// "a" có chấp nhận "b" theo bộ lọc của a không
function accepts(a, b) {
  const f = a.filter, age = ageOf(b.user.birthdate);
  if (f.genders.length && !f.genders.includes(b.user.gender)) return false;
  if (f.regions.length && !f.regions.includes(b.user.region)) return false;
  if (age < f.ageMin || age > f.ageMax) return false;
  if (f.maxKm && (!a.loc || !b.loc || distanceKm(a.loc, b.loc) > f.maxKm)) return false;
  return !a.excluded.has(b.user.id);
}

function makeLive(io, { db, users, config = {} }) {
  const cfg = { ...DEFAULTS, ...config, limits: { ...DEFAULTS.limits, ...config.limits } };
  const queue = [];              // người đang chờ: { socket, user, mode, filter, loc, excluded }
  const matches = new Map();     // socket.id -> lượt ghép
  const calls = new Map();       // socket.id -> cuộc gọi bạn bè đã nối
  const ringing = new Map();     // callId -> cuộc gọi đang đổ chuông
  const rooms = new Map();       // roomId -> phòng
  const roomOf = new Map();      // socket.id -> roomId
  const recent = new Map();      // "idNhỏ:idLớn" -> thời điểm được ghép lại
  const online = new Map();      // userId -> số kết nối
  const chatLimit = limiter(30, 10e3);

  const toUser = (id, ev, data) => io.to('u:' + id).emit(ev, data);
  const key = (x, y) => (x < y ? x + ':' + y : y + ':' + x);

  let onlineTimer = null;
  function announceOnline() {
    onlineTimer ??= setTimeout(() => { onlineTimer = null; io.emit('online', online.size); }, 500);
  }

  // ----- Ghép ẩn danh -----
  // Trước khi hai bên tim nhau chỉ gửi thông tin không định danh.
  function anonymous(p, viewer) {
    const u = p.user;
    const info = {
      avatar: u.avatar, age: ageOf(u.birthdate), gender: u.gender, region: u.region,
      shared: u.interests.filter(i => viewer.user.interests.includes(i)),
    };
    if (p.loc && viewer.loc) info.km = Math.round(distanceKm(p.loc, viewer.loc));
    return info;
  }
  function unqueue(socket) {
    const i = queue.findIndex(q => q.socket === socket);
    if (i >= 0) queue.splice(i, 1);
  }
  function tryMatch(me) {
    const now = Date.now();
    const other = queue.find(o => o !== me && o.mode === me.mode && o.user.id !== me.user.id
      && !(recent.get(key(o.user.id, me.user.id)) > now) && accepts(me, o) && accepts(o, me));
    if (!other) return false;
    unqueue(me.socket); unqueue(other.socket);
    const ms = cfg.limits[me.mode];
    const m = { mode: me.mode, sides: [me, other], likes: new Set(), log: [], mutual: false };
    m.timer = setTimeout(() => endMatch(m, 'timeout'), ms);
    for (const [i, p] of m.sides.entries()) {
      matches.set(p.socket.id, m);
      p.socket.emit('matched', { mode: m.mode, ms, initiator: i === 0, info: anonymous(m.sides[1 - i], p) });
    }
    return true;
  }
  function endMatch(m, reason, bySocket) {
    if (m.ended) return;
    m.ended = true;
    clearTimeout(m.timer);
    recent.set(key(m.sides[0].user.id, m.sides[1].user.id), Date.now() + cfg.cooldownMs);
    for (const p of m.sides) {
      matches.delete(p.socket.id);
      if (p.socket !== bySocket) p.socket.emit('match-ended', { reason });
    }
  }
  const otherSide = (m, socket) => m.sides.find(p => p.socket !== socket);

  async function saveDm(from, to, body) {
    await db.run('INSERT INTO messages (from_id,to_id,body,read) VALUES ($1,$2,$3,true)', [from, to, body]);
  }
  async function likeMatch(socket) {
    const m = matches.get(socket.id);
    if (!m || m.likes.has(socket.id)) return;
    m.likes.add(socket.id);
    const other = otherSide(m, socket), me = otherSide(m, other.socket);
    if (m.likes.size < 2) return void other.socket.emit('partner-liked');
    m.mutual = true;
    clearTimeout(m.timer);
    const earlier = m.log.splice(0);
    await users.befriend(me.user.id, other.user.id);
    for (const l of earlier) await saveDm(l.from, l.to, l.body);
    socket.emit('mutual', { mode: m.mode, user: friendUser(other.user) });
    other.socket.emit('mutual', { mode: m.mode, user: friendUser(me.user) });
    if (m.mode === 'text') { // đã có khung chat riêng để nói tiếp
      m.ended = true;
      for (const p of m.sides) matches.delete(p.socket.id);
    }
  }

  // ----- Gọi bạn bè -----
  const isBusy = (userId) => [...matches.values()].some(m => m.sides.some(p => p.user.id === userId))
    || [...calls.values()].some(c => c.users.includes(userId))
    || [...ringing.values()].some(c => c.users.includes(userId))
    || [...rooms.values()].some(r => r.members.has(userId));

  function stopRinging(call, reason) {
    if (!ringing.delete(call.id)) return;
    clearTimeout(call.timer);
    call.socket.emit('call-ended', { reason });
    toUser(call.users[1], 'ring-stop', { id: call.id });
  }
  function endCall(socket) {
    const c = calls.get(socket.id);
    if (!c) return;
    for (const s of c.sockets) {
      calls.delete(s.id);
      if (s !== socket) s.emit('call-ended', { reason: 'left' });
    }
  }

  // ----- Phòng -----
  const roomCard = (r) => ({
    id: r.id, name: r.name, size: cfg.roomSize, count: r.members.size,
    avatars: [...r.members.values()].map(m => m.user.avatar),
  });
  const memberCard = (r, m) => ({ ...publicUser(m.user), muted: m.muted, host: r.host === m.user.id });
  const announceRooms = () => io.emit('rooms', [...rooms.values()].map(roomCard));
  const roomState = (r) => ({ id: r.id, name: r.name, host: r.host, members: [...r.members.values()].map(m => memberCard(r, m)) });

  function leaveRoom(socket) {
    const r = rooms.get(roomOf.get(socket.id));
    roomOf.delete(socket.id);
    if (!r) return;
    const id = socket.data.user.id;
    r.members.delete(id);
    socket.leave('r:' + r.id);
    if (!r.members.size) rooms.delete(r.id);
    else {
      if (r.host === id) r.host = r.members.keys().next().value;
      io.to('r:' + r.id).emit('room-left', { id });
      io.to('r:' + r.id).emit('room-state', roomState(r));
    }
    announceRooms();
  }
  function enterRoom(socket, user, r) {
    r.members.set(user.id, { user, socket, muted: false });
    roomOf.set(socket.id, r.id);
    socket.join('r:' + r.id);
    io.to('r:' + r.id).emit('room-state', roomState(r));
    announceRooms();
    return { room: roomState(r) };
  }

  // Mỗi kết nối chỉ làm một việc một lúc
  function leaveAll(socket) {
    unqueue(socket);
    const m = matches.get(socket.id);
    if (m) endMatch(m, 'left', socket);
    for (const c of [...ringing.values()]) if (c.socket === socket) stopRinging(c, 'cancelled');
    endCall(socket);
    leaveRoom(socket);
  }

  io.use(async (socket, next) => {
    try {
      const token = readToken(socket.handshake.headers.cookie);
      const user = await users.bySession(token);
      if (!user) return next(new Error('unauthorized'));
      socket.data.user = user;
      socket.data.session = crypto.createHash('sha256').update(token).digest('hex');
      next();
    } catch (e) { console.error(e); next(new Error('server')); }
  });

  io.on('connection', (socket) => {
    const uid = socket.data.user.id;
    socket.join(['u:' + uid, 's:' + socket.data.session]);
    online.set(uid, (online.get(uid) || 0) + 1);
    announceOnline();
    socket.emit('rooms', [...rooms.values()].map(roomCard));

    // Bọc handler: luôn có ack, không để lỗi làm sập server
    const on = (ev, fn) => socket.on(ev, async (data, ack) => {
      if (typeof data === 'function') { ack = data; data = undefined; }
      const reply = typeof ack === 'function' ? ack : () => {};
      try { reply((await fn(data ?? {})) || {}); } catch (e) { console.error(ev, e); reply({ error: 'Có lỗi xảy ra, bạn thử lại.' }); }
    });
    // Đọc lại hồ sơ mới nhất trước khi cho người khác thấy
    const fresh = async () => {
      const user = await users.byId(uid);
      if (user) socket.data.user = user;
      return socket.connected ? user : null;
    };

    on('find', async ({ mode, filter, loc }) => {
      if (!Object.hasOwn(cfg.limits, mode)) return { error: 'Kiểu ghép không hợp lệ.' };
      leaveAll(socket);
      const ticket = socket.data.ticket = Symbol();
      const user = await fresh(), excluded = await users.excluded(uid);
      if (!user || !socket.connected || socket.data.ticket !== ticket) return;
      const me = { socket, user, mode, filter: cleanFilter(filter), loc: cleanLoc(loc), excluded };
      queue.push(me);
      socket.emit('waiting', { mode });
      tryMatch(me);
    });
    on('leave', () => { socket.data.ticket = null; leaveAll(socket); });
    on('like', () => likeMatch(socket));
    on('match-chat', async ({ body }) => {
      const m = matches.get(socket.id);
      body = text(body, 500);
      if (!m || !body) return;
      if (!chatLimit(uid)) return { error: 'Bạn nhắn hơi nhanh.' };
      const other = otherSide(m, socket);
      other.socket.emit('match-chat', { body });
      if (m.mutual) await saveDm(uid, other.user.id, body);
      else if (m.log.push({ from: uid, to: other.user.id, body }) > 300) m.log.shift();
      return { ok: true };
    });
    on('match-report', async ({ reason, block }) => {
      const m = matches.get(socket.id);
      if (!m) return { error: 'Lượt ghép đã kết thúc.' };
      const target = otherSide(m, socket).user.id;
      const said = m.log.filter(l => l.from === target).slice(-20).map(l => l.body).join('\n');
      endMatch(m, 'left', socket);
      await users.report(uid, target, reason, `ghép ${m.mode}\n${said}`);
      if (block !== false) await users.block(uid, target);
      return { ok: true };
    });

    // Tín hiệu WebRTC 1-1 (dùng chung cho ghép và gọi bạn)
    on('signal', (data) => {
      const m = matches.get(socket.id), c = calls.get(socket.id);
      const peer = m ? otherSide(m, socket).socket : c?.sockets.find(s => s !== socket);
      peer?.emit('signal', data);
    });

    on('call', async ({ to, video }) => {
      if (!Number.isInteger(to) || !(await users.areFriends(uid, to))) return { error: 'Hai bạn chưa là bạn bè.' };
      leaveAll(socket);
      if (isBusy(uid)) return { error: 'Bạn đang bận ở một thiết bị khác.' };
      if (!online.has(to)) return { error: 'Người ấy đang không trực tuyến.' };
      if (isBusy(to)) return { error: 'Người ấy đang bận.' };
      const call = { id: crypto.randomUUID(), socket, users: [uid, to], video: !!video };
      ringing.set(call.id, call);
      call.timer = setTimeout(() => stopRinging(call, 'no-answer'), cfg.ringMs);
      toUser(to, 'ring', { id: call.id, video: call.video, user: publicUser(socket.data.user) });
      return { id: call.id };
    });
    on('call-answer', ({ id, accept }) => {
      const call = ringing.get(id);
      if (!call || call.users[1] !== uid) return { error: 'Cuộc gọi đã kết thúc.' };
      if (!accept) return void stopRinging(call, 'declined');
      ringing.delete(id);
      clearTimeout(call.timer);
      leaveAll(socket);
      const c = { users: call.users, sockets: [call.socket, socket] };
      c.sockets.forEach(s => calls.set(s.id, c));
      socket.to('u:' + uid).emit('ring-stop', { id });
      socket.emit('call-start', { initiator: false, video: call.video });
      call.socket.emit('call-start', { initiator: true, video: call.video });
      return { ok: true };
    });

    on('room-create', async ({ name }) => {
      name = text(name, 40);
      if (name.length < 3) return { error: 'Tên phòng cần ít nhất 3 ký tự.' };
      const user = await fresh();
      if (!user) return { error: 'Mất kết nối.' };
      leaveAll(socket);
      if (isBusy(uid)) return { error: 'Bạn đang bận ở một thiết bị khác.' };
      const r = { id: crypto.randomUUID(), name, host: uid, members: new Map(), kicked: new Set() };
      rooms.set(r.id, r);
      return enterRoom(socket, user, r);
    });
    on('room-join', async ({ id }) => {
      const user = await fresh();
      const r = rooms.get(id);
      if (!r || !user) return { error: 'Phòng đã đóng.' };
      if (r.kicked.has(uid)) return { error: 'Chủ phòng đã mời bạn ra.' };
      for (const other of r.members.keys()) if (await users.isBlocked(uid, other)) return { error: 'Bạn không vào được phòng này.' };
      leaveAll(socket);
      if (isBusy(uid)) return { error: 'Bạn đang bận ở một thiết bị khác.' };
      if (!rooms.has(id) || !socket.connected) return { error: 'Phòng đã đóng.' };
      if (r.members.size >= cfg.roomSize) return { error: 'Phòng đã đủ người.' };
      return enterRoom(socket, user, r);
    });
    const myRoom = () => rooms.get(roomOf.get(socket.id));
    on('room-chat', ({ body }) => {
      const r = myRoom();
      body = text(body, 300);
      if (!r || !body) return;
      if (!chatLimit(uid)) return { error: 'Bạn nhắn hơi nhanh.' };
      socket.to('r:' + r.id).emit('room-chat', { from: uid, nickname: socket.data.user.nickname, body });
      return { ok: true };
    });
    on('room-mute', ({ muted }) => {
      const r = myRoom();
      if (!r) return;
      r.members.get(uid).muted = !!muted;
      io.to('r:' + r.id).emit('room-state', roomState(r));
    });
    on('room-kick', ({ id }) => {
      const r = myRoom(), target = r?.members.get(id);
      if (!target || r.host !== uid || id === uid) return;
      r.kicked.add(id);
      target.socket.emit('room-kicked');
      leaveRoom(target.socket);
    });
    on('room-signal', ({ to, data }) => {
      myRoom()?.members.get(to)?.socket.emit('room-signal', { from: uid, data });
    });

    socket.on('disconnect', () => {
      leaveAll(socket);
      const n = online.get(uid) - 1;
      if (n > 0) online.set(uid, n);
      else {
        online.delete(uid);
        for (const c of [...ringing.values()]) if (c.users[1] === uid) stopRinging(c, 'no-answer');
      }
      announceOnline();
    });
  });

  // Quét lại hàng chờ, vì người vừa gặp nhau chỉ được ghép lại sau cooldown
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, t] of recent) if (t <= now) recent.delete(k);
    for (const q of [...queue]) if (queue.includes(q)) tryMatch(q);
  }, 1000);
  sweep.unref();

  return {
    toUser,
    isOnline: (id) => online.has(id),
    dropSession: (token) => io.in('s:' + crypto.createHash('sha256').update(token).digest('hex')).disconnectSockets(true),
    dropUser: (id) => io.in('u:' + id).disconnectSockets(true),
    // Vừa chặn nhau thì tách khỏi mọi thứ đang chung
    separate(x, y) {
      for (const q of queue) { if (q.user.id === x) q.excluded.add(y); if (q.user.id === y) q.excluded.add(x); }
      for (const m of new Set(matches.values())) if (m.sides.every(p => [x, y].includes(p.user.id))) endMatch(m, 'left');
      for (const c of new Set(calls.values())) if (c.users.includes(x) && c.users.includes(y)) {
        for (const s of c.sockets) { calls.delete(s.id); s.emit('call-ended', { reason: 'left' }); }
      }
      for (const c of [...ringing.values()]) if (c.users.includes(x) && c.users.includes(y)) stopRinging(c, 'cancelled');
      for (const r of rooms.values()) if (r.members.has(x) && r.members.has(y)) {
        const s = r.members.get(x).socket;
        s.emit('room-kicked');
        leaveRoom(s);
      }
      toUser(y, 'friends-changed', {});
    },
  };
}

module.exports = { makeLive };
