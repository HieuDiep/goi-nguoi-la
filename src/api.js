// REST: tài khoản, bạn bè, tin nhắn, bảng tin
const express = require('express');
const { UserError, publicUser, friendUser, selfUser, text } = require('./users');

const COOKIE = 'sid';
function readToken(cookieHeader = '') {
  const m = cookieHeader.match(/(?:^|;\s*)sid=([\w-]+)/);
  return m ? m[1] : null;
}

// Giới hạn tần suất đơn giản, lưu trong bộ nhớ
function limiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => { const t = Date.now(); for (const [k, h] of hits) if (h.until < t) hits.delete(k); }, windowMs).unref();
  return (key) => {
    const t = Date.now();
    let h = hits.get(key);
    if (!h || h.until < t) hits.set(key, h = { n: 0, until: t + windowMs });
    return ++h.n <= max;
  };
}

function makeApi({ db, users, live }) {
  const api = express.Router();
  api.use(express.json({ limit: '20kb' }));

  const loginLimit = limiter(10, 15 * 60e3), registerLimit = limiter(40, 60 * 60e3), writeLimit = limiter(40, 30e3);
  const tooMany = () => new UserError('Bạn thao tác hơi nhanh, chờ một lát rồi thử lại.', 429);
  const setCookie = (req, res, token) => res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 60 * 86400e3,
  });

  api.post('/register', async (req, res) => {
    if (!registerLimit(req.ip)) throw tooMany();
    const { user, token } = await users.register(req.body || {});
    setCookie(req, res, token);
    res.json({ me: selfUser(user) });
  });
  api.post('/login', async (req, res) => {
    const b = req.body || {};
    if (!loginLimit(req.ip + '|' + text(b.username, 24).toLowerCase())) throw tooMany();
    const { user, token } = await users.login(b);
    setCookie(req, res, token);
    res.json({ me: selfUser(user) });
  });

  api.use(async (req, res, next) => {
    req.token = readToken(req.headers.cookie);
    req.user = await users.bySession(req.token);
    if (!req.user) throw new UserError('Bạn cần đăng nhập.', 401);
    if (req.method !== 'GET' && !writeLimit(req.user.id)) throw tooMany();
    next();
  });

  // Nạp người dùng :uid, coi như không tồn tại nếu có một bên chặn
  api.param('uid', async (req, res, next, v) => {
    const id = /^\d{1,9}$/.test(v) ? +v : 0;
    req.target = id && id !== req.user.id ? await users.byId(id) : null;
    if (!req.target) throw new UserError('Không tìm thấy người này.', 404);
    next();
  });
  const visible = async (req) => {
    if (await users.isBlocked(req.user.id, req.target.id)) throw new UserError('Không tìm thấy người này.', 404);
  };
  api.param('pid', async (req, res, next, v) => {
    const id = /^\d{1,9}$/.test(v) ? +v : 0;
    req.post = id ? await db.one('SELECT * FROM posts WHERE id=$1', [id]) : null;
    if (!req.post || await users.isBlocked(req.user.id, req.post.user_id)) throw new UserError('Bài viết không còn nữa.', 404);
    next();
  });

  // ----- Tài khoản -----
  api.get('/me', (req, res) => res.json({ me: selfUser(req.user) }));
  api.put('/me', async (req, res) => res.json({ me: selfUser(await users.update(req.user.id, req.body || {})) }));
  api.post('/logout', async (req, res) => {
    await users.logout(req.token);
    live.dropSession(req.token);
    res.clearCookie(COOKIE).json({});
  });
  api.post('/me/delete', async (req, res) => {
    if (!loginLimit('xoa|' + req.user.id)) throw tooMany();
    await users.remove(req.user, req.body?.password);
    live.dropUser(req.user.id);
    res.clearCookie(COOKIE).json({});
  });

  // ----- Người khác -----
  api.get('/users/:uid', async (req, res) => {
    await visible(req);
    const friend = await users.areFriends(req.user.id, req.target.id);
    const hearted = await db.one('SELECT 1 AS ok FROM hearts WHERE from_id=$1 AND to_id=$2', [req.user.id, req.target.id]);
    res.json({ user: friend ? friendUser(req.target) : publicUser(req.target), friend, hearted: !!hearted });
  });
  api.post('/users/:uid/heart', async (req, res) => {
    await visible(req);
    const me = req.user.id, to = req.target.id;
    if (await users.areFriends(me, to)) return res.json({ friend: true });
    const back = await db.one('SELECT 1 AS ok FROM hearts WHERE from_id=$1 AND to_id=$2', [to, me]);
    if (back) {
      await users.befriend(me, to);
      live.toUser(to, 'friend-new', { user: friendUser(req.user) });
      return res.json({ friend: true });
    }
    const fresh = await db.one('INSERT INTO hearts (from_id, to_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING from_id', [me, to]);
    if (fresh) live.toUser(to, 'hearted', { user: publicUser(req.user) });
    res.json({ friend: false });
  });
  api.post('/users/:uid/block', async (req, res) => {
    await users.block(req.user.id, req.target.id);
    live.separate(req.user.id, req.target.id);
    res.json({});
  });
  api.delete('/users/:uid/block', async (req, res) => {
    await db.run('DELETE FROM blocks WHERE user_id=$1 AND target_id=$2', [req.user.id, req.target.id]);
    res.json({});
  });
  api.post('/users/:uid/report', async (req, res) => {
    await users.report(req.user.id, req.target.id, req.body?.reason, 'hồ sơ');
    res.json({});
  });
  api.get('/blocks', async (req, res) => {
    const rows = await db.all('SELECT u.* FROM blocks b JOIN users u ON u.id=b.target_id WHERE b.user_id=$1 ORDER BY u.nickname', [req.user.id]);
    res.json({ users: rows.map(publicUser) });
  });

  // ----- Bạn bè và tin nhắn -----
  api.get('/friends', async (req, res) => {
    const me = req.user.id;
    const rows = await db.all(
      `SELECT u.*, m.body AS last_body, m.from_id AS last_from, COALESCE(m.created_at, f.created_at) AS last_at,
         (SELECT COUNT(*)::int FROM messages x WHERE x.from_id=u.id AND x.to_id=$1 AND NOT x.read) AS unread
       FROM friends f JOIN users u ON u.id = CASE WHEN f.a=$1 THEN f.b ELSE f.a END
       LEFT JOIN LATERAL (SELECT * FROM messages m
         WHERE LEAST(m.from_id,m.to_id)=f.a AND GREATEST(m.from_id,m.to_id)=f.b ORDER BY m.id DESC LIMIT 1) m ON true
       WHERE f.a=$1 OR f.b=$1 ORDER BY last_at DESC`, [me]);
    const hearts = await db.all(
      `SELECT u.* FROM hearts h JOIN users u ON u.id=h.from_id WHERE h.to_id=$1
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=$1 AND b.target_id=u.id) OR (b.user_id=u.id AND b.target_id=$1))
       ORDER BY h.created_at DESC LIMIT 50`, [me]);
    res.json({
      friends: rows.map(u => ({
        ...friendUser(u), online: live.isOnline(u.id), unread: u.unread,
        last: u.last_body ? { body: u.last_body, mine: u.last_from === me } : null, lastAt: u.last_at,
      })),
      hearts: hearts.map(publicUser),
    });
  });
  api.delete('/friends/:uid', async (req, res) => {
    await users.unfriend(req.user.id, req.target.id);
    live.toUser(req.target.id, 'friends-changed', {});
    res.json({});
  });
  const needFriend = async (req) => {
    if (!(await users.areFriends(req.user.id, req.target.id))) throw new UserError('Hai bạn chưa là bạn bè.', 403);
  };
  api.get('/messages/:uid', async (req, res) => {
    await needFriend(req);
    const me = req.user.id, other = req.target.id;
    const before = Number.isInteger(+req.query.before) && +req.query.before > 0 ? +req.query.before : 2147483647;
    const rows = await db.all(
      `SELECT * FROM messages WHERE LEAST(from_id,to_id)=LEAST($1::int,$2::int) AND GREATEST(from_id,to_id)=GREATEST($1::int,$2::int)
       AND id < $3 ORDER BY id DESC LIMIT 50`, [me, other, before]);
    await db.run('UPDATE messages SET read=true WHERE from_id=$1 AND to_id=$2 AND NOT read', [other, me]);
    res.json({
      user: friendUser(req.target), online: live.isOnline(other), more: rows.length === 50,
      messages: rows.reverse().map(m => ({ id: m.id, mine: m.from_id === me, body: m.body, at: m.created_at })),
    });
  });
  api.post('/messages/:uid', async (req, res) => {
    await needFriend(req);
    const body = text(req.body?.body, 1000);
    if (!body) throw new UserError('Tin nhắn đang trống.');
    const m = await db.one('INSERT INTO messages (from_id,to_id,body) VALUES ($1,$2,$3) RETURNING *', [req.user.id, req.target.id, body]);
    live.toUser(req.target.id, 'dm', { from: req.user.id, nickname: req.user.nickname, id: m.id, body, at: m.created_at });
    res.json({ message: { id: m.id, mine: true, body, at: m.created_at } });
  });
  api.post('/messages/:uid/read', async (req, res) => {
    await db.run('UPDATE messages SET read=true WHERE from_id=$1 AND to_id=$2 AND NOT read', [req.target.id, req.user.id]);
    res.json({});
  });

  // ----- Bảng tin -----
  const NOT_BLOCKED = `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=$1 AND b.target_id=u.id) OR (b.user_id=u.id AND b.target_id=$1))`;
  const author = (r) => ({ id: r.uid, nickname: r.nickname, avatar: r.avatar });
  api.get('/posts', async (req, res) => {
    const before = Number.isInteger(+req.query.before) && +req.query.before > 0 ? +req.query.before : 2147483647;
    const rows = await db.all(
      `SELECT p.id, p.body, p.created_at, u.id AS uid, u.nickname, u.avatar,
         (SELECT COUNT(*)::int FROM post_likes l WHERE l.post_id=p.id) AS likes,
         (SELECT COUNT(*)::int FROM comments c WHERE c.post_id=p.id) AS comments,
         EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id=p.id AND l.user_id=$1) AS liked
       FROM posts p JOIN users u ON u.id=p.user_id
       WHERE p.id < $2 AND ${NOT_BLOCKED} ORDER BY p.id DESC LIMIT 20`, [req.user.id, before]);
    res.json({
      more: rows.length === 20,
      posts: rows.map(r => ({ id: r.id, body: r.body, at: r.created_at, author: author(r), mine: r.uid === req.user.id, likes: r.likes, comments: r.comments, liked: r.liked })),
    });
  });
  api.post('/posts', async (req, res) => {
    const body = text(req.body?.body, 500);
    if (!body) throw new UserError('Bài viết đang trống.');
    const p = await db.one('INSERT INTO posts (user_id, body) VALUES ($1,$2) RETURNING id', [req.user.id, body]);
    res.json({ id: p.id });
  });
  api.delete('/posts/:pid', async (req, res) => {
    if (req.post.user_id !== req.user.id) throw new UserError('Đây không phải bài của bạn.', 403);
    await db.run('DELETE FROM posts WHERE id=$1', [req.post.id]);
    res.json({});
  });
  api.post('/posts/:pid/like', async (req, res) => {
    const gone = await db.one('DELETE FROM post_likes WHERE post_id=$1 AND user_id=$2 RETURNING post_id', [req.post.id, req.user.id]);
    if (!gone) await db.run('INSERT INTO post_likes (post_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [req.post.id, req.user.id]);
    const c = await db.one('SELECT COUNT(*)::int AS n FROM post_likes WHERE post_id=$1', [req.post.id]);
    res.json({ liked: !gone, likes: c.n });
  });
  api.post('/posts/:pid/report', async (req, res) => {
    await users.report(req.user.id, req.post.user_id, req.body?.reason, `bài viết #${req.post.id}: ${req.post.body}`);
    res.json({});
  });
  api.get('/posts/:pid/comments', async (req, res) => {
    const rows = await db.all(
      `SELECT c.id, c.body, c.created_at, u.id AS uid, u.nickname, u.avatar FROM comments c JOIN users u ON u.id=c.user_id
       WHERE c.post_id=$2 AND ${NOT_BLOCKED} ORDER BY c.id LIMIT 200`, [req.user.id, req.post.id]);
    res.json({ comments: rows.map(r => ({ id: r.id, body: r.body, at: r.created_at, author: author(r) })) });
  });
  api.post('/posts/:pid/comments', async (req, res) => {
    const body = text(req.body?.body, 300);
    if (!body) throw new UserError('Bình luận đang trống.');
    await db.run('INSERT INTO comments (post_id,user_id,body) VALUES ($1,$2,$3)', [req.post.id, req.user.id, body]);
    res.json({});
  });

  api.use((req, res) => res.status(404).json({ error: 'Không có đường dẫn này.' }));
  api.use((err, req, res, next) => {
    if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
    if (err.type) return res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ.' });
    console.error(err);
    res.status(500).json({ error: 'Máy chủ gặp lỗi, bạn thử lại sau.' });
  });
  return api;
}

module.exports = { makeApi, readToken, limiter };
