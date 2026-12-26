// Tài khoản, phiên đăng nhập, quan hệ giữa người dùng
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const GENDERS = ['nam', 'nu', 'khac'];
const REGIONS = ['bac', 'trung', 'nam'];
const INTERESTS = ['Âm nhạc', 'Phim', 'Game', 'Du lịch', 'Nấu ăn', 'Đọc sách', 'Thể thao', 'Anime', 'Thú cưng', 'Cà phê', 'Công nghệ', 'Tâm sự khuya'];
const SESSION_DAYS = 60;

class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

function ageOf(birthdate, now = new Date()) {
  const [y, m, d] = birthdate.split('-').map(Number);
  const passed = now.getMonth() + 1 > m || (now.getMonth() + 1 === m && now.getDate() >= d);
  return now.getFullYear() - y - (passed ? 0 : 1);
}

function cleanAvatar(a = {}) {
  const n = (v, max) => (Number.isInteger(v) && v >= 0 && v < max ? v : 0);
  return { s: n(a?.s, 6), c: n(a?.c, 8), f: n(a?.f, 6) };
}

function cleanProfile(b) {
  const p = {
    nickname: text(b.nickname, 24),
    gender: b.gender, region: b.region,
    avatar: cleanAvatar(b.avatar),
    bio: text(b.bio, 160),
    interests: Array.isArray(b.interests) ? INTERESTS.filter(i => b.interests.includes(i)).slice(0, 6) : [],
    contact: text(b.contact, 100),
  };
  if (p.nickname.length < 2) throw new UserError('Biệt danh cần ít nhất 2 ký tự.');
  if (!GENDERS.includes(p.gender)) throw new UserError('Bạn chưa chọn giới tính.');
  if (!REGIONS.includes(p.region)) throw new UserError('Bạn chưa chọn vùng miền.');
  return p;
}

function checkBirthdate(v) {
  const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  if (!ok || ageOf(v) > 99) throw new UserError('Ngày sinh chưa đúng.');
  if (ageOf(v) < 18) throw new UserError('App chỉ dành cho người từ 18 tuổi.');
  return v;
}

// Ai cũng xem được
const publicUser = (u) => ({
  id: u.id, nickname: u.nickname, age: ageOf(u.birthdate), gender: u.gender, region: u.region,
  avatar: u.avatar, bio: u.bio, interests: u.interests,
});
// Chỉ bạn bè mới thấy liên lạc
const friendUser = (u) => ({ ...publicUser(u), contact: u.contact });
const selfUser = (u) => ({ ...friendUser(u), username: u.username, birthdate: u.birthdate });

function makeUsers(db) {
  const pair = (x, y) => (x < y ? [x, y] : [y, x]);

  async function hashPassword(pw) {
    const salt = crypto.randomBytes(16);
    return salt.toString('hex') + ':' + (await scrypt(pw, salt, 32)).toString('hex');
  }
  async function checkPassword(pw, stored) {
    const [salt, key] = stored.split(':').map(h => Buffer.from(h, 'hex'));
    return crypto.timingSafeEqual(key, await scrypt(pw, salt, 32));
  }

  async function newSession(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    await db.run('INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)', [hash(token), userId]);
    return token;
  }

  return {
    async register(b) {
      const username = text(b.username, 24).toLowerCase();
      if (!/^[a-z0-9_.]{3,24}$/.test(username)) throw new UserError('Tên đăng nhập gồm 3 đến 24 chữ không dấu, số, dấu chấm hoặc gạch dưới.');
      if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) throw new UserError('Mật khẩu cần ít nhất 8 ký tự.');
      const p = cleanProfile(b), birthdate = checkBirthdate(b.birthdate);
      const u = await db.one(
        `INSERT INTO users (username, pass, nickname, birthdate, gender, region, avatar, bio, interests, contact)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (username) DO NOTHING RETURNING *`,
        [username, await hashPassword(b.password), p.nickname, birthdate, p.gender, p.region,
          JSON.stringify(p.avatar), p.bio, JSON.stringify(p.interests), p.contact]);
      if (!u) throw new UserError('Tên đăng nhập này đã có người dùng.', 409);
      return { user: u, token: await newSession(u.id) };
    },
    async login(b) {
      const u = await db.one('SELECT * FROM users WHERE username = $1', [text(b.username, 24).toLowerCase()]);
      if (!u || typeof b.password !== 'string' || b.password.length > 200 || !(await checkPassword(b.password, u.pass))) {
        throw new UserError('Sai tên đăng nhập hoặc mật khẩu.', 401);
      }
      return { user: u, token: await newSession(u.id) };
    },
    bySession: (token) => (token ? db.one(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.created_at > now() - make_interval(days => $2)`, [hash(token), SESSION_DAYS]) : undefined),
    logout: (token) => db.run('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]),
    async remove(user, password) {
      if (typeof password !== 'string' || !(await checkPassword(password, user.pass))) throw new UserError('Mật khẩu chưa đúng.', 403);
      await db.run('DELETE FROM users WHERE id = $1', [user.id]);
    },
    byId: (id) => db.one('SELECT * FROM users WHERE id = $1', [id]),
    async update(id, b) {
      const p = cleanProfile(b);
      return db.one(
        `UPDATE users SET nickname=$2, gender=$3, region=$4, avatar=$5, bio=$6, interests=$7, contact=$8 WHERE id=$1 RETURNING *`,
        [id, p.nickname, p.gender, p.region, JSON.stringify(p.avatar), p.bio, JSON.stringify(p.interests), p.contact]);
    },

    areFriends: async (x, y) => !!(await db.one('SELECT 1 AS ok FROM friends WHERE a=$1 AND b=$2', pair(x, y))),
    befriend: async (x, y) => {
      await db.run('INSERT INTO friends (a, b) VALUES ($1, $2) ON CONFLICT DO NOTHING', pair(x, y));
      await db.run('DELETE FROM hearts WHERE (from_id=$1 AND to_id=$2) OR (from_id=$2 AND to_id=$1)', [x, y]);
    },
    unfriend: async (x, y) => {
      await db.run('DELETE FROM friends WHERE a=$1 AND b=$2', pair(x, y));
      await db.run('DELETE FROM hearts WHERE (from_id=$1 AND to_id=$2) OR (from_id=$2 AND to_id=$1)', [x, y]);
    },
    isBlocked: async (x, y) => !!(await db.one(
      'SELECT 1 AS ok FROM blocks WHERE (user_id=$1 AND target_id=$2) OR (user_id=$2 AND target_id=$1)', [x, y])),
    // Những người không nên ghép với mình: đã là bạn, hoặc có một bên chặn
    async excluded(id) {
      const rows = await db.all(
        `SELECT CASE WHEN a=$1 THEN b ELSE a END AS id FROM friends WHERE a=$1 OR b=$1
         UNION SELECT CASE WHEN user_id=$1 THEN target_id ELSE user_id END FROM blocks WHERE user_id=$1 OR target_id=$1`, [id]);
      return new Set(rows.map(r => r.id));
    },
    async block(me, target) {
      await db.run('INSERT INTO blocks (user_id, target_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [me, target]);
      await this.unfriend(me, target);
    },
    report: (me, target, reason, context) => db.run(
      'INSERT INTO reports (reporter_id, target_id, reason, context) VALUES ($1,$2,$3,$4)',
      [me, target, text(reason, 200) || 'Không ghi lý do', context]),
  };
}

module.exports = { makeUsers, UserError, publicUser, friendUser, selfUser, ageOf, text, GENDERS, REGIONS, INTERESTS };
