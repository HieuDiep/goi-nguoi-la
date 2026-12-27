import {
  h, icon, blob, toast, sheet, confirmSheet, reportSheet, chips, composer, bubble, sys, facts, ago,
  avatarEditor, randomAvatar, GENDER, REGION, INTERESTS,
} from './ui.js';
import { api, socket } from './net.js';
import * as stage from './stage.js';

const root = document.getElementById('app');
const st = { me: null, tab: 'match', online: 0, rooms: [], friends: [], hearts: [], chat: null };
const entries = (o) => Object.entries(o);

// Bộ lọc và vị trí chỉ nằm trên máy này
const store = {
  get prefs() { try { return JSON.parse(localStorage.getItem('prefs')) || {}; } catch { return {}; } },
  set prefs(v) { localStorage.setItem('prefs', JSON.stringify(v)); },
};
stage.init({
  get me() { return st.me; },
  prefs: () => ({ filter: store.prefs.filter, loc: store.prefs.loc }),
  openChat, openProfile, refresh: loadFriends,
});
const attempt = async (fn) => { try { return await fn(); } catch (e) { if (e.status === 401) signedOut(); toast(e.message); } };

// ----- Đăng nhập, đăng ký -----
function signedOut() {
  stage.quit(false); socket.disconnect();
  Object.assign(st, { me: null, tab: 'match', chat: null, friends: [], hearts: [] });
  authScreen('login');
}
const field = (label, input) => h('label', { class: 'field' }, h('span', {}, label), input);
function submitForm(run, ...kids) {
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    err.textContent = ''; btn.disabled = true;
    try { await run(Object.fromEntries(new FormData(form))); } catch (x) { err.textContent = x.message; }
    btn.disabled = false;
  } }, ...kids.slice(0, -1), err, kids.at(-1));
  return form;
}
function profileFields(u, setAvatar) {
  const gender = chips(entries(GENDER), [u.gender], { single: true, name: 'Giới tính' });
  const region = chips(entries(REGION), [u.region], { single: true, name: 'Vùng miền' });
  return {
    read: () => ({ gender: gender.values()[0], region: region.values()[0] }),
    els: [
      avatarEditor(u.avatar, setAvatar),
      field('Biệt danh', h('input', { name: 'nickname', maxlength: '24', required: true, value: u.nickname || '' })),
      h('div', { class: 'field' }, h('span', {}, 'Giới tính'), gender),
      h('div', { class: 'field' }, h('span', {}, 'Vùng miền'), region)],
  };
}
function authScreen(kind) {
  const login = kind === 'login';
  let avatar = randomAvatar();
  const enter = ({ me }) => start(me);
  const name = field('Tên đăng nhập', h('input', { name: 'username', autocomplete: 'username', autocapitalize: 'none', maxlength: '24', required: true }));
  const pass = field('Mật khẩu', h('input', { name: 'password', type: 'password', autocomplete: login ? 'current-password' : 'new-password', minlength: login ? null : '8', required: true }));
  const pf = !login && profileFields({ avatar }, (a) => { avatar = a; });
  const form = login
    ? submitForm(async (d) => enter(await api('POST', '/login', d)), name, pass, h('button', { class: 'btn', type: 'submit' }, 'Đăng nhập'))
    : submitForm(async (d) => enter(await api('POST', '/register', { ...d, ...pf.read(), avatar })),
      ...pf.els,
      field('Ngày sinh (từ 18 tuổi)', h('input', { name: 'birthdate', type: 'date', required: true, min: '1930-01-01' })),
      name, pass,
      h('p', { class: 'dim small' }, 'Khi tạo tài khoản, bạn xác nhận đã đủ 18 tuổi và đồng ý không quấy rối, không gửi nội dung tình dục, không lừa đảo. Người vi phạm có thể bị báo cáo và chặn.'),
      h('button', { class: 'btn', type: 'submit' }, 'Tạo tài khoản'));
  root.replaceChildren(h('main', { class: 'auth' },
    login && h('div', { class: 'hero' }, blob({ s: 0, c: 0, f: 0 }, 96), blob({ s: 2, c: 1, f: 1 }, 120), blob({ s: 3, c: 2, f: 4 }, 84)),
    h('h1', {}, login ? 'Gọi Người Lạ' : 'Tạo tài khoản'),
    h('p', { class: 'dim' }, login ? 'Nói chuyện ẩn danh vài phút. Cả hai cùng tim thì thành bạn, không thì thôi.' : 'Người lạ chỉ thấy avatar, tuổi, giới tính và vùng miền của bạn.'),
    form,
    h('button', { class: 'link', onclick: () => authScreen(login ? 'register' : 'login') }, login ? 'Chưa có tài khoản? Tạo mới' : 'Đã có tài khoản? Đăng nhập')));
  scrollTo(0, 0);
}

// ----- Khung chính -----
const TABS = [['match', 'Ghép'], ['rooms', 'Phòng'], ['feed', 'Bảng tin'], ['chat', 'Tin nhắn'], ['me', 'Tôi']];
const VIEWS = { match: matchView, rooms: roomsView, feed: feedView, chat: friendsView, me: meView };
function render() {
  if (!st.me) return;
  const unread = st.friends.reduce((n, f) => n + f.unread, 0) + st.hearts.length;
  root.replaceChildren(
    h('main', { class: 'view ' + st.tab }, VIEWS[st.tab]()),
    h('nav', { class: 'tabs' }, TABS.map(([id, label]) => h('button', {
      'aria-current': id === st.tab ? 'page' : null, onclick: () => go(id),
    }, h('span', { class: 'tabic' }, icon(id), id === 'chat' && unread > 0 && h('span', { class: 'badge' }, String(Math.min(unread, 99)))), label))));
}
function go(tab) {
  st.tab = tab; render(); scrollTo(0, 0);
  if (tab === 'chat') loadFriends();
  if (tab === 'feed') loadPosts();
}
function start(me) {
  st.me = me;
  socket.connect();
  go('match'); loadFriends();
}

// ----- Ghép -----
function matchView() {
  const f = store.prefs.filter || {};
  const active = [f.genders?.length, f.regions?.length, f.ageMin > 18 || (f.ageMax && f.ageMax < 99), f.maxKm].filter(Boolean).length;
  const tile = (mode, title, text, ic) => h('button', { class: 'tile ' + mode, onclick: () => stage.find(mode) },
    h('span', { class: 'tileic' }, icon(ic)), h('span', { class: 'grow' }, h('b', {}, title), h('span', {}, text)));
  return [
    h('div', { class: 'hello' }, blob(st.me.avatar, 84), h('div', {}, h('h1', {}, 'Chào ' + st.me.nickname), h('p', { class: 'dim', id: 'online' }, onlineText()))),
    tile('text', 'Tâm sự ẩn danh', 'Nhắn tin 3 phút với người lạ', 'chat'),
    tile('voice', 'Gọi ẩn danh', 'Nghe giọng nhau 7 phút', 'phone'),
    tile('video', 'Gọi video', 'Bật camera 7 phút, thấy mặt nhau', 'video'),
    h('button', { class: 'btn soft', onclick: filterSheet }, icon('filter'), active ? `Bộ lọc (${active} điều kiện)` : 'Bộ lọc: ai cũng được'),
    h('p', { class: 'dim small' }, 'Cả hai cùng bấm Tim trước khi hết giờ thì thành bạn, biết tên nhau và nhắn tiếp được.')];
}
const onlineText = () => (st.online > 1 ? `${st.online} người đang mở app` : 'Hiện chỉ có mình bạn đang mở app');

function filterSheet() {
  const p = store.prefs, f = p.filter || {};
  let loc = p.loc || null;
  sheet('Muốn gặp ai?', (close) => {
    const genders = chips(entries(GENDER), f.genders || [], { name: 'Giới tính' }), regions = chips(entries(REGION), f.regions || [], { name: 'Vùng miền' });
    const num = (v, label) => h('input', { type: 'number', min: '18', max: '99', value: String(v), 'aria-label': label, inputmode: 'numeric' });
    const min = num(f.ageMin || 18, 'Tuổi từ'), max = num(f.ageMax || 99, 'Tuổi đến');
    const km = h('select', { 'aria-label': 'Khoảng cách' }, [[0, 'Không giới hạn'], [10, 'Trong 10 km'], [30, 'Trong 30 km'], [100, 'Trong 100 km'], [300, 'Trong 300 km']].map(([v, t]) => h('option', { value: String(v) }, t)));
    km.value = String(f.maxKm || 0);
    const note = h('p', { class: 'dim small' }), btn = h('button', { class: 'btn soft', type: 'button', onclick: () => {
      if (loc) { loc = null; return draw(); }
      note.textContent = 'Đang lấy vị trí';
      navigator.geolocation?.getCurrentPosition(
        (g) => { loc = { lat: +g.coords.latitude.toFixed(2), lng: +g.coords.longitude.toFixed(2) }; draw(); }, // làm tròn khoảng 1 km
        () => { note.textContent = 'Không lấy được vị trí. Bạn kiểm tra quyền vị trí của trình duyệt.'; }, { timeout: 10000 });
    } });
    const draw = () => {
      km.disabled = !loc; if (!loc) km.value = '0';
      btn.textContent = loc ? 'Ngừng chia sẻ vị trí' : 'Dùng vị trí của tôi';
      note.textContent = loc ? 'Người khác chỉ thấy khoảng cách, không thấy vị trí của bạn.' : 'Cần vị trí để lọc theo khoảng cách.';
    };
    draw();
    return [
      h('div', { class: 'field' }, h('span', {}, 'Giới tính (bỏ trống là ai cũng được)'), genders),
      h('div', { class: 'field' }, h('span', {}, 'Tuổi'), h('div', { class: 'two' }, min, max)),
      h('div', { class: 'field' }, h('span', {}, 'Vùng miền (bỏ trống là mọi miền)'), regions),
      h('div', { class: 'field' }, h('span', {}, 'Khoảng cách'), km, btn, note),
      h('button', { class: 'btn', onclick: () => {
        const age = (el, d) => Math.min(99, Math.max(18, parseInt(el.value, 10) || d));
        const a = [age(min, 18), age(max, 99)].sort((x, y) => x - y);
        store.prefs = { loc, filter: { genders: genders.values(), regions: regions.values(), ageMin: a[0], ageMax: a[1], maxKm: +km.value } };
        close(); render();
      } }, 'Lưu bộ lọc')];
  });
}

// ----- Phòng -----
function roomsView() {
  return [
    h('div', { class: 'head' }, h('h1', {}, 'Phòng nói chuyện'), h('button', { class: 'round ink', 'aria-label': 'Tạo phòng', onclick: createRoom }, icon('plus'))),
    st.rooms.length ? h('div', { class: 'list' }, st.rooms.map(r => h('button', { class: 'card roomcard', onclick: () => stage.enterRoom('room-join', { id: r.id }) },
      h('b', {}, r.name), h('span', { class: 'stack' }, r.avatars.map(a => blob(a, 40))), h('span', { class: 'dim' }, `${r.count}/${r.size} người`))))
      : empty({ s: 4, c: 4, f: 3 }, 'Chưa có phòng nào mở', 'Mở một phòng, đặt chủ đề rồi chờ mọi người vào nói chuyện cùng.', 'Tạo phòng', createRoom)];
}
const empty = (a, title, text, action, run) => h('div', { class: 'empty' }, blob(a, 96), h('h2', {}, title), h('p', { class: 'dim' }, text), action && h('button', { class: 'btn', onclick: run }, action));
function createRoom() {
  sheet('Tạo phòng', (close) => submitForm(async (d) => {
    if (d.name.trim().length < 3) throw new Error('Tên phòng cần ít nhất 3 ký tự.');
    close(); await stage.enterRoom('room-create', { name: d.name });
  }, field('Tên hoặc chủ đề', h('input', { name: 'name', maxlength: '40', required: true, placeholder: 'Ai chưa ngủ vào đây' })),
  h('p', { class: 'dim small' }, 'Tối đa 8 người, ai cũng vào được. Bạn có thể mời người ra khỏi phòng.'),
  h('button', { class: 'btn', type: 'submit' }, 'Mở phòng')));
}

// ----- Bảng tin -----
let feedList, feedMore;
function feedView() {
  feedList = h('div', { class: 'list' });
  feedMore = h('button', { class: 'btn soft', hidden: true, onclick: () => loadPosts(+feedList.lastChild.dataset.id) }, 'Xem thêm');
  return [h('h1', {}, 'Bảng tin'),
    composer('Bạn đang nghĩ gì?', 500, async (body) => { await api('POST', '/posts', { body }); await loadPosts(); }),
    feedList, feedMore];
}
async function loadPosts(before) {
  const list = feedList;
  const r = await attempt(() => api('GET', '/posts' + (before ? '?before=' + before : '')));
  if (!r || list !== feedList) return;
  const cards = r.posts.map(postCard);
  if (before) list.append(...cards);
  else list.replaceChildren(...(cards.length ? cards : [empty({ s: 1, c: 5, f: 2 }, 'Chưa có bài nào', 'Viết vài dòng, biết đâu có người đang nghĩ giống bạn.')]));
  feedMore.hidden = !r.more;
}
function postCard(p) {
  const count = h('span', {}, String(p.likes)), comments = h('span', {}, String(p.comments));
  const like = h('button', { class: 'mini like', 'aria-pressed': String(p.liked), 'aria-label': 'Thích', onclick: () => attempt(async () => {
    const r = await api('POST', `/posts/${p.id}/like`);
    like.setAttribute('aria-pressed', String(r.liked)); count.textContent = r.likes;
  }) }, icon('heart'), count);
  const el = h('article', { class: 'card post', 'data-id': String(p.id) },
    h('header', {},
      h('button', { class: 'who', onclick: () => (p.mine ? go('me') : openProfile(p.author.id)) }, blob(p.author.avatar, 40), h('span', {}, h('b', {}, p.author.nickname), h('small', { class: 'dim' }, ago(p.at)))),
      h('button', { class: 'round sm', 'aria-label': 'Tùy chọn', onclick: () => (p.mine
        ? confirmSheet('Xóa bài này?', 'Bài viết và bình luận sẽ mất hẳn.', 'Xóa', () => attempt(async () => { await api('DELETE', '/posts/' + p.id); el.remove(); }))
        : reportSheet('Chúng tôi sẽ lưu lại nội dung bài này để xem xét.', (reason) => attempt(async () => { await api('POST', `/posts/${p.id}/report`, { reason }); toast('Đã gửi báo cáo.'); }))) }, icon('more'))),
    h('p', { class: 'body' }, p.body),
    h('footer', {}, like, h('button', { class: 'mini', 'aria-label': 'Bình luận', onclick: () => commentsSheet(p, comments) }, icon('chat'), comments)));
  return el;
}
function commentsSheet(p, counter) {
  const list = h('div', { class: 'comments' });
  const load = () => attempt(async () => {
    const r = await api('GET', `/posts/${p.id}/comments`);
    counter.textContent = r.comments.length;
    list.replaceChildren(...(r.comments.length ? r.comments.map(c => h('div', { class: 'comment' }, blob(c.author.avatar, 32), h('div', {}, h('b', {}, c.author.nickname), h('p', {}, c.body)))) : [sys('Chưa có bình luận.')]));
  });
  sheet('Bình luận', () => [list, composer('Viết bình luận', 300, async (body) => { await api('POST', `/posts/${p.id}/comments`, { body }); await load(); })]);
  load();
}

// ----- Hồ sơ người khác -----
async function openProfile(id) {
  const r = await attempt(() => api('GET', '/users/' + id));
  if (!r) return;
  const u = r.user;
  sheet(u.nickname, (close) => {
    const heart = h('button', { class: 'heart', disabled: r.hearted, onclick: () => attempt(async () => {
      const x = await api('POST', `/users/${id}/heart`);
      loadFriends();
      if (x.friend) { close(); toast(`Bạn và ${u.nickname} đã tim nhau, giờ nhắn tin được rồi.`, () => openChat(u)); }
      else { heart.disabled = true; heart.lastChild.textContent = 'Đã tim'; toast('Đã gửi tim. Người ấy tim lại thì hai bạn thành bạn.'); }
    }) }, icon('heart'), h('span', {}, r.hearted ? 'Đã tim' : 'Tim'));
    return [
      h('div', { class: 'profile' }, blob(u.avatar, 120), h('p', { class: 'dim' }, facts(u)), u.bio && h('p', {}, u.bio),
        u.interests.length > 0 && h('div', { class: 'tags' }, u.interests.map(i => h('span', {}, i))),
        u.contact && h('p', { class: 'contact' }, 'Liên lạc: ' + u.contact)),
      r.friend ? (stage.busy() ? null : h('button', { class: 'btn', onclick: () => { close(); openChat(u); } }, 'Nhắn tin')) : heart,
      h('div', { class: 'menu' },
        r.friend && h('button', { onclick: () => { close(); confirmSheet('Hủy kết bạn?', 'Hai bạn sẽ không nhắn và gọi cho nhau được nữa.', 'Hủy kết bạn', () => attempt(async () => { await api('DELETE', '/friends/' + id); leftChat(id); })); } }, 'Hủy kết bạn'),
        h('button', { onclick: () => { close(); reportSheet('Người này sẽ không biết ai đã báo cáo.', (reason) => attempt(async () => { await api('POST', `/users/${id}/report`, { reason }); toast('Đã gửi báo cáo.'); })); } }, 'Báo cáo'),
        h('button', { class: 'red', onclick: () => { close(); confirmSheet('Chặn ' + u.nickname + '?', 'Hai bạn sẽ không thấy bài viết, không ghép và không nhắn được cho nhau.', 'Chặn', () => attempt(async () => { await api('POST', `/users/${id}/block`); leftChat(id); toast('Đã chặn.'); })); } }, 'Chặn'))].filter(Boolean);
  });
}
function leftChat(id) { if (st.chat?.id === id) closeChat(); loadFriends(); if (st.tab === 'feed') loadPosts(); }

// ----- Bạn bè, tin nhắn -----
async function loadFriends() {
  if (!st.me) return;
  try { Object.assign(st, await api('GET', '/friends')); } catch (e) { if (e.status === 401) signedOut(); return; }
  if (st.tab !== 'feed' && !st.chat && !root.querySelector('form')) render(); else updateBadge();
}
function updateBadge() {
  const n = st.friends.reduce((a, f) => a + f.unread, 0) + st.hearts.length;
  const slot = root.querySelectorAll('.tabic')[3];
  slot?.querySelector('.badge')?.remove();
  if (n) slot?.append(h('span', { class: 'badge' }, String(Math.min(n, 99))));
}
function friendsView() {
  return [
    h('h1', {}, 'Tin nhắn'),
    st.hearts.length > 0 && h('section', {}, h('h2', {}, 'Đã tim bạn'), h('div', { class: 'hearts' }, st.hearts.map(u => h('button', { onclick: () => openProfile(u.id) }, blob(u.avatar, 64), u.nickname)))),
    st.friends.length ? h('div', { class: 'list flat' }, st.friends.map(f => h('button', { class: 'friend' + (f.unread ? ' unread' : ''), onclick: () => openChat(f) },
      h('span', { class: 'seatface' }, blob(f.avatar, 52), f.online && h('span', { class: 'dot', title: 'Đang mở app' })),
      h('span', { class: 'grow' }, h('b', {}, f.nickname), h('span', { class: 'preview' }, f.last ? (f.last.mine ? 'Bạn: ' : '') + f.last.body : 'Hai bạn vừa thành bạn')),
      f.unread > 0 ? h('span', { class: 'badge' }, String(f.unread)) : h('small', { class: 'dim' }, ago(f.lastAt)))))
      : empty({ s: 5, c: 3, f: 0 }, 'Chưa có bạn nào', 'Ghép với người lạ và tim nhau, họ sẽ xuất hiện ở đây.', 'Đi ghép', () => go('match'))].filter(Boolean);
}
async function openChat(user) {
  const r = await attempt(() => api('GET', '/messages/' + user.id));
  if (!r) return;
  const log = h('div', { class: 'log', role: 'log' });
  let first = r.messages[0]?.id;
  const older = h('button', { class: 'link', hidden: !r.more, onclick: () => attempt(async () => {
    const x = await api('GET', `/messages/${user.id}?before=${first}`), keep = log.scrollHeight;
    older.after(...x.messages.map(m => bubble(m.body, m.mine)));
    first = x.messages[0]?.id ?? first; older.hidden = !x.more; log.scrollTop = log.scrollHeight - keep;
  }) }, 'Tin cũ hơn');
  log.append(older, ...(r.messages.length ? r.messages.map(m => bubble(m.body, m.mine)) : [sys('Hai bạn đã là bạn. Nhắn câu đầu tiên đi.')]));
  const add = (el) => { log.append(el); log.scrollTop = log.scrollHeight; };
  st.chat = { id: user.id, add };
  root.replaceChildren(h('main', { class: 'talk dm' },
    h('header', {},
      h('button', { class: 'round sm', 'aria-label': 'Quay lại', onclick: closeChat }, icon('back')),
      h('button', { class: 'who grow', onclick: () => openProfile(user.id) }, blob(r.user.avatar, 40), h('span', {}, h('b', {}, r.user.nickname), h('small', { class: 'dim' }, r.online ? 'Đang mở app' : 'Không trực tuyến'))),
      h('button', { class: 'round sm', 'aria-label': 'Gọi thoại', onclick: () => stage.callFriend(r.user, false) }, icon('phone')),
      h('button', { class: 'round sm', 'aria-label': 'Gọi video', onclick: () => stage.callFriend(r.user, true) }, icon('video'))),
    log,
    composer('Nhắn tin', 1000, async (body) => { await api('POST', '/messages/' + user.id, { body }); add(bubble(body, true)); })));
  log.scrollTop = log.scrollHeight;
}
function closeChat() { st.chat = null; go('chat'); }

// ----- Tôi -----
function meView() {
  const me = st.me;
  let avatar = me.avatar;
  const pf = profileFields(me, (a) => { avatar = a; }), likes = chips(INTERESTS.map(i => [i, i]), me.interests, { name: 'Sở thích' });
  return [h('h1', {}, 'Hồ sơ của tôi'),
    submitForm(async (d) => {
      const interests = likes.values();
      if (interests.length > 6) throw new Error('Chọn tối đa 6 sở thích.');
      st.me = (await api('PUT', '/me', { ...d, ...pf.read(), avatar, interests })).me;
      toast('Đã lưu hồ sơ.');
    }, ...pf.els,
    field('Giới thiệu ngắn', h('textarea', { name: 'bio', maxlength: '160', rows: '3' }, me.bio)),
    h('div', { class: 'field' }, h('span', {}, 'Sở thích (tối đa 6)'), likes),
    field('Liên lạc (Zalo, Facebook, SĐT), chỉ bạn bè thấy', h('input', { name: 'contact', maxlength: '100', value: me.contact })),
    h('button', { class: 'btn', type: 'submit' }, 'Lưu hồ sơ')),
    h('div', { class: 'menu' },
      h('button', { onclick: blockedSheet }, 'Người đã chặn'),
      h('button', { onclick: () => attempt(async () => { await api('POST', '/logout', {}); signedOut(); }) }, 'Đăng xuất'),
      h('button', { class: 'red', onclick: deleteSheet }, 'Xóa tài khoản'))];
}
async function blockedSheet() {
  const r = await attempt(() => api('GET', '/blocks'));
  if (r) sheet('Người đã chặn', () => (r.users.length ? h('div', { class: 'list flat' }, r.users.map(u => {
    const row = h('div', { class: 'friend' }, blob(u.avatar, 44), h('b', { class: 'grow' }, u.nickname),
      h('button', { class: 'link', onclick: () => attempt(async () => { await api('DELETE', `/users/${u.id}/block`); row.remove(); }) }, 'Bỏ chặn'));
    return row;
  })) : h('p', { class: 'dim' }, 'Bạn chưa chặn ai.')));
}
const deleteSheet = () => sheet('Xóa tài khoản', (close) => submitForm(async (d) => {
  await api('POST', '/me/delete', d); close(); signedOut(); toast('Tài khoản đã được xóa.');
}, h('p', {}, 'Hồ sơ, bạn bè, tin nhắn và bài viết của bạn sẽ mất hẳn, không lấy lại được.'),
field('Nhập mật khẩu để xác nhận', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
h('button', { class: 'btn danger', type: 'submit' }, 'Xóa tài khoản')));

// ----- Sự kiện thời gian thực -----
socket.on('online', (n) => { st.online = n; const el = document.getElementById('online'); if (el) el.textContent = onlineText(); });
socket.on('rooms', (rooms) => { st.rooms = rooms; if (st.me && st.tab === 'rooms' && !st.chat) render(); });
socket.on('dm', (m) => {
  if (st.chat?.id === m.from) { st.chat.add(bubble(m.body, false)); api('POST', `/messages/${m.from}/read`, {}).catch(() => {}); return; }
  toast(`${m.nickname}: ${m.body.slice(0, 60)}`, () => { if (!stage.busy()) openChat({ id: m.from }); });
  loadFriends();
});
socket.on('hearted', ({ user }) => { toast(user.nickname + ' đã tim bạn', () => openProfile(user.id)); loadFriends(); });
socket.on('friend-new', ({ user }) => { toast(`Bạn và ${user.nickname} đã tim nhau`, () => { if (!stage.busy()) openChat(user); }); loadFriends(); });
socket.on('friends-changed', () => loadFriends());
socket.on('connect_error', (e) => { if (e.message === 'unauthorized' && st.me) signedOut(); });

api('GET', '/me').then(r => start(r.me)).catch((e) => { authScreen('login'); if (e.status !== 401) toast(e.message); });
