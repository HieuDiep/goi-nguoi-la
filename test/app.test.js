const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { createApp } = require('../src/app');

let app, base, n = 0;
const open = [];
before(async () => {
  app = await createApp({ databaseUrl: process.env.TEST_DATABASE_URL, config: { limits: { text: 400, voice: 5000 }, cooldownMs: 300, ringMs: 400 } });
  await new Promise(r => app.server.listen(0, r));
  base = 'http://localhost:' + app.server.address().port;
});
after(async () => { open.forEach(s => s.disconnect()); await app.close(); });

async function user(over = {}) {
  const u = { username: 'user' + (++n), password: 'matkhau123', nickname: 'Bạn ' + n, birthdate: '2000-01-01', gender: 'nam', region: 'bac', contact: 'zalo' + n, ...over };
  const res = await fetch(base + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(u) });
  const json = await res.json();
  if (!res.ok) return { status: res.status, ...json };
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const call = async (method, path, body) => {
    const r = await fetch(base + '/api' + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { ...json.me, cookie, get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), del: (p) => call('DELETE', p) };
}
async function sock(u) {
  const s = connect(base, { extraHeaders: { cookie: u.cookie }, transports: ['websocket'], forceNew: true });
  open.push(s);
  s.log = [];
  s.onAny((ev, data) => s.log.push([ev, data]));
  s.next = async (ev) => {
    for (let i = 0; i < 150; i++) {
      const at = s.log.findIndex(l => l[0] === ev);
      if (at >= 0) return s.log.splice(at, 1)[0][1];
      await new Promise(r => setTimeout(r, 20));
    }
    throw new Error('Không nhận được sự kiện ' + ev);
  };
  s.ask = (ev, d = {}) => s.timeout(3000).emitWithAck(ev, d);
  await new Promise((ok, no) => { s.on('connect', ok); s.on('connect_error', no); });
  return s;
}
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function friends() {
  const [a, b] = [await user(), await user()];
  await a.post(`/users/${b.id}/heart`);
  assert.equal((await b.post(`/users/${a.id}/heart`)).friend, true);
  return [a, b];
}

test('đăng ký: chặn dưới 18, trùng tên, và không đăng nhập thì không vào được', async () => {
  const y = new Date().getFullYear() - 17;
  assert.equal((await user({ birthdate: `${y}-01-01` })).status, 400);
  assert.equal((await user({ birthdate: '2000-02-31' })).status, 400);
  const a = await user();
  assert.equal((await user({ username: a.username })).status, 409);
  assert.equal((await fetch(base + '/api/friends')).status, 401);
  await assert.rejects(sock({ cookie: 'sid=sai' }));
});

test('chat ẩn danh: không lộ danh tính, hết giờ thì dừng', async () => {
  const a = await user(), b = await user({ gender: 'nu' });
  const sa = await sock(a), sb = await sock(b);
  sa.emit('find', { mode: 'text' }); sb.emit('find', { mode: 'text' });
  const ma = await sa.next('matched'); await sb.next('matched');
  assert.equal(ma.info.gender, 'nu');
  for (const k of ['id', 'nickname', 'contact', 'bio']) assert.equal(ma.info[k], undefined);
  assert.equal((await sa.next('match-ended')).reason, 'timeout');
  await sb.next('match-ended');
  assert.equal((await a.get('/friends')).friends.length, 0);
});

test('cả hai tim thì thành bạn, giữ tin đã nhắn và thấy liên lạc', async () => {
  const a = await user(), b = await user();
  const sa = await sock(a), sb = await sock(b);
  sa.emit('find', { mode: 'text' }); sb.emit('find', { mode: 'text' });
  await sa.next('matched'); await sb.next('matched');
  await sa.ask('match-chat', { body: 'chào bạn' });
  assert.equal((await sb.next('match-chat')).body, 'chào bạn');
  sa.emit('like'); await sb.next('partner-liked'); sb.emit('like');
  assert.equal((await sa.next('mutual')).user.nickname, b.nickname);
  assert.equal((await sb.next('mutual')).user.contact, a.contact);
  const dm = await b.get('/messages/' + a.id);
  assert.deepEqual(dm.messages.map(m => [m.mine, m.body]), [[false, 'chào bạn']]);
});

test('bộ lọc phải hợp cả hai chiều, và bạn bè không ghép lại với nhau', async () => {
  const nam = await user(), nu = await user({ gender: 'nu', birthdate: '1980-01-01' });
  const s1 = await sock(nam), s2 = await sock(nu);
  s1.emit('find', { mode: 'voice', filter: { genders: ['nu'], ageMax: 30 } });
  s2.emit('find', { mode: 'voice' });
  await wait(150);
  assert.ok(!s1.log.some(l => l[0] === 'matched'));
  s1.emit('find', { mode: 'voice', filter: { genders: ['nu'] } });
  await s1.next('matched'); await s2.next('matched');
  s1.emit('like'); s2.emit('like'); await s1.next('mutual');
  s1.emit('leave'); await s2.next('match-ended');
  s1.emit('find', { mode: 'voice' }); s2.emit('find', { mode: 'voice' });
  await wait(1500);
  assert.ok(!s1.log.some(l => l[0] === 'matched'));
  s1.emit('leave'); s2.emit('leave');
});

test('báo cáo trong lúc ghép thì lưu lại, chặn luôn và không gặp lại', async () => {
  const a = await user(), b = await user();
  const sa = await sock(a), sb = await sock(b);
  sa.emit('find', { mode: 'voice' }); sb.emit('find', { mode: 'voice' });
  await sa.next('matched'); await sb.next('matched');
  await sb.ask('match-chat', { body: 'lời khó nghe' });
  assert.equal((await sa.ask('match-report', { reason: 'Quấy rối' })).ok, true);
  await sb.next('match-ended');
  const r = await app.db.one('SELECT * FROM reports WHERE target_id=$1', [b.id]);
  assert.match(r.context, /lời khó nghe/);
  assert.equal((await b.get('/users/' + a.id)).status, 404);
});

test('chỉ bạn bè mới nhắn và gọi được cho nhau', async () => {
  const [a, b] = await friends(), c = await user();
  assert.equal((await c.post('/messages/' + a.id, { body: 'hi' })).status, 403);
  const sa = await sock(a), sb = await sock(b), sc = await sock(c);
  await a.post('/messages/' + b.id, { body: 'alo' });
  assert.equal((await sb.next('dm')).body, 'alo');
  assert.equal((await b.get('/friends')).friends[0].unread, 1);
  assert.ok((await sc.ask('call', { to: a.id })).error);
  await sa.ask('call', { to: b.id });
  assert.equal((await sa.next('call-ended')).reason, 'no-answer');
  const { id } = await sa.ask('call', { to: b.id });
  await sb.ask('call-answer', { id, accept: true });
  assert.equal((await sa.next('call-start')).initiator, true);
  sa.emit('signal', { x: 1 });
  assert.deepEqual(await sb.next('signal'), { x: 1 });
  sb.disconnect();
  assert.equal((await sa.next('call-ended')).reason, 'left');
});

test('phòng: vào, nhắn, mời ra, chuyển chủ phòng, tự đóng khi trống', async () => {
  const [a, b, c] = [await user(), await user(), await user()];
  const [sa, sb, sc] = [await sock(a), await sock(b), await sock(c)];
  const { room } = await sa.ask('room-create', { name: 'Đêm khuya' });
  await sb.ask('room-join', { id: room.id });
  assert.equal((await sc.ask('room-join', { id: room.id })).room.members.length, 3);
  sb.emit('room-kick', { id: c.id }); // không phải chủ phòng
  await wait(50);
  assert.ok(!sc.log.some(l => l[0] === 'room-kicked'));
  sa.emit('room-kick', { id: c.id }); await sc.next('room-kicked');
  assert.ok((await sc.ask('room-join', { id: room.id })).error);
  sb.log.length = 0;
  sa.emit('leave');
  assert.equal((await sb.next('room-state')).host, b.id);
  sb.emit('leave'); await wait(50);
  assert.ok((await sa.ask('room-join', { id: room.id })).error);
});

test('bảng tin: tim, bình luận, chặn thì không thấy bài', async () => {
  const [a, b] = [await user(), await user()];
  const { id } = await a.post('/posts', { body: 'Hôm nay mưa' });
  assert.deepEqual((({ liked, likes }) => ({ liked, likes }))(await b.post(`/posts/${id}/like`)), { liked: true, likes: 1 });
  await b.post(`/posts/${id}/comments`, { body: 'Ừ mưa to' });
  assert.equal((await a.get('/posts')).posts.find(p => p.id === id).comments, 1);
  assert.equal((await b.del('/posts/' + id)).status, 403);
  await a.post(`/users/${b.id}/block`);
  assert.ok(!(await b.get('/posts')).posts.some(p => p.id === id));
});

test('xoá tài khoản cần đúng mật khẩu', async () => {
  const a = await user();
  assert.equal((await a.post('/me/delete', { password: 'sai' })).status, 403);
  assert.equal((await a.post('/me/delete', { password: 'matkhau123' })).status, 200);
  assert.equal((await a.get('/me')).status, 401);
});
