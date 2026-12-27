// Màn hình toàn phần: đang tìm, đang ghép, gọi bạn bè, trong phòng
import { h, icon, blob, toast, sys, bubble, composer, facts, reportSheet, confirmSheet, sheet } from './ui.js';
import { api, socket, ask, openMedia, closeMedia, Peer } from './net.js';

const stage = document.getElementById('stage'), audioBox = document.getElementById('audio');
export const MODES = {
  text: { name: 'Tâm sự ẩn danh', find: 'Đang tìm người tâm sự' },
  voice: { name: 'Gọi ẩn danh', find: 'Đang tìm người nghe máy' },
  video: { name: 'Gọi video', find: 'Đang tìm người gọi video' },
};
const PROMPTS = [
  'Hôm nay có chuyện gì làm bạn vui không?', 'Bài hát bạn nghe đi nghe lại dạo này là gì?', 'Nếu mai được nghỉ, bạn sẽ đi đâu?',
  'Món nào bạn ăn hoài không chán?', 'Bạn là người thức khuya hay dậy sớm?', 'Điều gì ở người mới quen làm bạn thấy dễ chịu?',
  'Phim nào bạn muốn được quên đi để xem lại từ đầu?', 'Hồi nhỏ bạn muốn làm nghề gì?',
];
let app;           // { me, prefs(), openChat(user), refresh() }
let now = null;    // hoạt động hiện tại
let token = 0;     // tăng mỗi lần đổi hoạt động, để bỏ qua việc cũ
export const init = (ctx) => { app = ctx; };
export const busy = () => !!now;

function show(...kids) { stage.replaceChildren(...kids); stage.hidden = false; document.body.classList.add('staged'); }
function clear() {
  token++;
  if (now) {
    clearInterval(now.tick); now.peer?.close(); now.peers?.forEach(p => p.close());
    closeMedia(now.stream); now.wake?.release().catch(() => {});
  }
  now = null;
  audioBox.replaceChildren();
}
export function quit(tell = true) {
  clear();
  if (tell) socket.emit('leave');
  stage.hidden = true; stage.replaceChildren(); document.body.classList.remove('staged');
}
async function begin(kind, video) {
  clear();
  const t = token;
  const stream = kind === 'text' ? null : await openMedia(video);
  if (t !== token) { closeMedia(stream); return false; }
  now = { kind, stream };
  // Giữ màn hình sáng khi gọi, vì nhiều máy sẽ ngắt cuộc gọi khi tắt màn hình
  if (stream) navigator.wakeLock?.request('screen').then(w => { if (t === token && now) now.wake = w; else w.release(); }).catch(() => {});
  return true;
}
const clock = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');

function playAudio(id, stream) {
  let el = audioBox.querySelector(`[data-id="${id}"]`);
  if (!el) audioBox.append(el = h('audio', { 'data-id': String(id), autoplay: true }));
  el.srcObject = stream;
  el.play().catch(() => {});
}
function muteButton(onchange) {
  const b = h('button', { class: 'round', 'aria-label': 'Tắt mic', 'aria-pressed': 'false', onclick: () => {
    const track = now.stream.getAudioTracks()[0];
    track.enabled = !track.enabled;
    b.replaceChildren(icon(track.enabled ? 'mic' : 'micoff'));
    b.setAttribute('aria-pressed', String(!track.enabled));
    b.setAttribute('aria-label', track.enabled ? 'Tắt mic' : 'Bật mic');
    onchange?.(!track.enabled);
  } }, icon('mic'));
  return b;
}

// ----- Ghép ẩn danh -----
export async function find(mode) {
  try { if (!(await begin(mode, mode === 'video'))) return; } catch (e) { quit(false); return toast(e.message); }
  waiting(mode);
  socket.emit('find', { mode, ...app.prefs() });
}
function waiting(mode) {
  const t0 = Date.now(), secs = h('span', { class: 'num' }, '00:00');
  const hint = h('p', { class: 'dim' }, 'Bạn có thể hủy bất cứ lúc nào.');
  now.tick = setInterval(() => {
    const s = Math.floor((Date.now() - t0) / 1000);
    secs.textContent = clock(s);
    if (s === 20) hint.textContent = 'Hơi vắng người hợp bộ lọc. Nới bộ lọc sẽ dễ gặp hơn.';
  }, 1000);
  show(h('div', { class: 'wait' },
    h('div', { class: 'pair seeking' }, blob(app.me.avatar, 120), h('div', { class: 'ghost' }, '?')),
    h('h1', {}, MODES[mode].find), secs, hint,
    h('button', { class: 'btn soft', onclick: () => quit() }, 'Hủy tìm')));
}

socket.on('matched', ({ mode, ms, initiator, info }) => {
  if (!now || now.kind !== mode) return socket.emit('leave');
  clearInterval(now.tick);
  const run = token, endsAt = Date.now() + ms, big = mode !== 'text';
  const log = h('div', { class: 'log', role: 'log' });
  const add = (el) => { log.append(el); log.scrollTop = log.scrollHeight; };
  const time = h('span', { class: 'num' }, clock(ms / 1000));
  const status = h('p', { class: 'status' }, big ? 'Đang nối máy' : '');
  const title = h('h1', {}, 'Người lạ');
  const remote = h('video', { autoplay: true, playsInline: true, muted: true }), local = h('video', { autoplay: true, playsInline: true, muted: true, class: 'selfview' });
  const like = h('button', { class: 'heart', onclick: () => {
    like.disabled = true; like.classList.add('on'); like.lastChild.textContent = 'Đã tim';
    socket.emit('like'); add(sys('Bạn đã tim. Chờ người ấy tim lại nhé.'));
  } }, icon('heart'), h('span', {}, 'Tim'));
  const ring = h('div', { class: 'pair' }, blob(app.me.avatar, 76), h('div', { class: 'timer' }, time), blob(info.avatar, 76));
  now.tick = setInterval(() => {
    const left = Math.max(0, endsAt - Date.now());
    time.textContent = clock(Math.ceil(left / 1000));
    ring.style.setProperty('--gap', left / ms);
    ring.classList.toggle('last', left < 30e3);
  }, 250);
  ring.style.setProperty('--gap', 1);
  now.match = { info, add, like, title, status, ring, time };

  const send = composer('Nhắn tin', 500, async (body) => { await ask('match-chat', { body }); add(bubble(body, true)); });
  add(sys(info.shared.length ? 'Hai bạn cùng thích: ' + info.shared.join(', ') : 'Chào nhau một câu đi.'));
  show(h('div', { class: 'talk ' + mode },
    h('header', {},
      h('button', { class: 'round sm', 'aria-label': 'Rời đi', onclick: () => quit() }, icon('close')),
      h('span', { class: 'grow' }, MODES[mode].name),
      h('button', { class: 'round sm', 'aria-label': 'Báo cáo và chặn', onclick: () => reportSheet('Cuộc trò chuyện sẽ dừng ngay và hai bạn không gặp lại nhau nữa.', async (reason) => {
        try { await ask('match-report', { reason }); if (run === token) quit(); toast('Đã báo cáo và chặn người này.'); } catch (e) { toast(e.message); }
      }) }, icon('flag'))),
    mode === 'video' && h('div', { class: 'screen' }, remote, local),
    ring, title, h('p', { class: 'dim' }, facts(info)), status,
    log,
    h('div', { class: 'actions' },
      big && muteButton(),
      like,
      h('button', { class: 'round', 'aria-label': 'Gợi ý câu hỏi', title: 'Gợi ý câu hỏi', onclick: () => { send.input.value = PROMPTS[Math.floor(Math.random() * PROMPTS.length)]; send.input.focus(); } }, icon('dice'))),
    send));
  if (big) link({ initiator, remote, local, status, onup: () => { status.textContent = 'Đã nối máy'; } });
});

// Nối WebRTC 1-1 cho cả ghép ẩn danh lẫn gọi bạn bè
function link({ initiator, remote, local, status, onup }) {
  if (local && now.stream.getVideoTracks().length) local.srcObject = now.stream;
  now.peer = new Peer({
    stream: now.stream, initiator, send: (d) => socket.emit('signal', d),
    onstream: (s) => { playAudio('peer', s); if (remote) remote.srcObject = s; },
    onstate: (st) => {
      if (st === 'connected') onup();
      if (st === 'disconnected') status.textContent = 'Mạng chập chờn';
      if (st === 'failed') status.textContent = 'Không nối được máy vì mạng chặn. Bạn vẫn nhắn tin được.';
    },
  });
}
socket.on('signal', (d) => now?.peer?.receive(d));
socket.on('match-chat', ({ body }) => now?.match?.add(bubble(body, false)));
socket.on('partner-liked', () => { now?.match?.like.classList.add('beat'); now?.match?.add(sys('Người ấy đã tim bạn.')); });

socket.on('mutual', ({ mode, user }) => {
  if (!now?.match) return;
  const m = now.match;
  app.refresh();
  if (mode === 'text') clear();
  else {
    clearInterval(now.tick);
    m.ring.classList.add('joined'); m.ring.classList.remove('last');
    m.time.textContent = 'Bạn bè'; m.title.textContent = user.nickname; m.like.remove();
    m.add(sys('Hai bạn đã là bạn. Cứ nói chuyện thoải mái, không giới hạn giờ.'));
  }
  const el = h('div', { class: 'reveal' },
    h('div', { class: 'pair joined' }, blob(app.me.avatar, 120), blob(user.avatar, 120)),
    h('h1', {}, 'Hai bạn đã tim nhau'),
    h('p', { class: 'big' }, 'Người lạ ấy là ', h('b', {}, user.nickname)),
    user.contact && h('p', { class: 'contact' }, 'Liên lạc: ' + user.contact),
    h('button', { class: 'btn', onclick: () => { el.remove(); if (mode === 'text') { quit(false); app.openChat(user); } } }, mode === 'text' ? 'Nhắn tiếp' : 'Nói tiếp'));
  if (mode === 'text') show(el); else stage.append(el);
});

const ENDED = { timeout: ['Hết giờ rồi', 'Lần này hai bạn chưa cùng tim nhau.'], left: ['Người ấy đã rời đi', 'Không sao, còn nhiều người khác.'] };
socket.on('match-ended', ({ reason }) => {
  if (!now?.match) return;
  const mode = now.kind, [title, text] = ENDED[reason] || ENDED.left, avatar = now.match.info.avatar;
  clear();
  show(h('div', { class: 'wait' },
    h('div', { class: 'pair apart' }, blob(app.me.avatar, 96), blob(avatar, 96)),
    h('h1', {}, title), h('p', { class: 'dim' }, text),
    h('button', { class: 'btn', onclick: () => find(mode) }, 'Tìm người khác'),
    h('button', { class: 'btn soft', onclick: () => quit() }, 'Về trang chính')));
});

// ----- Gọi bạn bè -----
function callScreen(user, text, buttons) {
  const status = h('p', { class: 'status num' }, text);
  const remote = h('video', { autoplay: true, playsInline: true, muted: true }), local = h('video', { autoplay: true, playsInline: true, muted: true, class: 'selfview' });
  const screen = h('div', { class: 'screen', hidden: true }, remote, local);
  const face = h('div', { class: 'face' }, blob(user.avatar, 160));
  const actions = h('div', { class: 'actions' }, buttons);
  show(h('div', { class: 'wait call' }, screen, face, h('h1', {}, user.nickname), status, actions));
  return { user, status, remote, local, screen, face, actions };
}
const hangButton = () => h('button', { class: 'round danger', 'aria-label': 'Kết thúc', onclick: () => quit() }, icon('hang'));

export async function callFriend(user, video) {
  try {
    if (!(await begin('call', video))) return;
    now.call = callScreen(user, 'Đang gọi', [hangButton()]);
    await ask('call', { to: user.id, video });
  } catch (e) { quit(); toast(e.message); }
}
let ringing = null;
socket.on('ring', ({ id, video, user }) => {
  const stopTone = ringTone();
  const close = () => { el.remove(); stopTone(); ringing = null; };
  const el = h('div', { class: 'incoming', role: 'alertdialog', 'aria-label': 'Cuộc gọi đến' },
    blob(user.avatar, 56),
    h('div', { class: 'grow' }, h('b', {}, user.nickname), h('div', { class: 'dim' }, video ? 'gọi video cho bạn' : 'gọi cho bạn')),
    h('button', { class: 'round danger', 'aria-label': 'Từ chối', onclick: () => { close(); socket.emit('call-answer', { id, accept: false }); } }, icon('hang')),
    h('button', { class: 'round go', 'aria-label': 'Nghe máy', onclick: async () => {
      close();
      try {
        if (!(await begin('call', video))) return;
        now.call = callScreen(user, 'Đang nối máy', [hangButton()]);
        await ask('call-answer', { id, accept: true });
      } catch (e) { socket.emit('call-answer', { id, accept: false }); quit(); toast(e.message); }
    } }, icon('phone')));
  ringing = { id, close };
  document.getElementById('layer').append(el);
});
socket.on('ring-stop', ({ id }) => { if (ringing?.id === id) ringing.close(); });
socket.on('call-start', ({ initiator, video }) => {
  const c = now?.call;
  if (!c) return socket.emit('leave');
  c.status.textContent = 'Đang nối máy';
  c.actions.prepend(muteButton());
  if (video) { c.screen.hidden = false; c.face.hidden = true; }
  link({ initiator, remote: c.remote, local: c.local, status: c.status, onup: () => {
    if (now.tick) return void (c.status.textContent = 'Đã nối lại');
    const t0 = Date.now();
    now.tick = setInterval(() => { c.status.textContent = clock(Math.floor((Date.now() - t0) / 1000)); }, 1000);
  } });
});
const CALL_END = { 'no-answer': 'Người ấy không nghe máy.', declined: 'Người ấy đang bận.', left: 'Cuộc gọi đã kết thúc.', cancelled: 'Cuộc gọi đã kết thúc.' };
socket.on('call-ended', ({ reason }) => { if (now?.call) { quit(false); toast(CALL_END[reason] || CALL_END.left); } });

// Chuông gọi đến, tạo bằng WebAudio nên không cần tệp âm thanh
function ringTone() {
  try {
    const ctx = new AudioContext();
    const beep = () => [0, .25].forEach(d => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + d;
      o.frequency.value = d ? 660 : 520; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .22);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .23);
    });
    beep(); const i = setInterval(beep, 1600);
    navigator.vibrate?.([300, 200, 300]);
    return () => { clearInterval(i); ctx.close(); };
  } catch { return () => {}; }
}

// ----- Phòng nói chuyện -----
export async function enterRoom(ev, data) {
  try {
    if (!(await begin('room', false))) return;
    const run = token;
    now.peers = new Map();
    const seats = h('div', { class: 'seats' }), log = h('div', { class: 'log', role: 'log' }), title = h('h1', {});
    const add = (el) => { log.append(el); log.scrollTop = log.scrollHeight; };
    now.room = { seats, title, add, ids: null };
    const { room } = await ask(ev, data);
    if (run !== token) return;
    show(h('div', { class: 'talk room' },
      h('header', {},
        h('button', { class: 'round sm', 'aria-label': 'Rời phòng', onclick: () => quit() }, icon('close')),
        h('div', { class: 'grow' }, title)),
      seats, log,
      h('div', { class: 'actions' }, muteButton((muted) => socket.emit('room-mute', { muted }))),
      composer('Nhắn cho cả phòng', 300, async (body) => { await ask('room-chat', { body }); add(bubble(body, true)); })));
    drawRoom(room);
    // Người vào sau chủ động nối tới từng người đang có mặt
    for (const m of room.members) if (m.id !== app.me.id) roomPeer(m.id, true);
  } catch (e) { quit(); toast(e.message); }
}
function roomPeer(id, initiator) {
  now.peers.get(id)?.close();
  const p = new Peer({ stream: now.stream, initiator, send: (data) => socket.emit('room-signal', { to: id, data }), onstream: (s) => playAudio(id, s) });
  now.peers.set(id, p);
  return p;
}
function drawRoom(room) {
  const r = now.room, ids = new Set(room.members.map(m => m.id)), iHost = room.host === app.me.id;
  if (r.ids) for (const m of room.members) if (!r.ids.has(m.id)) r.add(sys(m.nickname + ' vừa vào phòng'));
  r.ids = ids;
  r.title.textContent = room.name;
  r.seats.replaceChildren(...room.members.map(m => h('button', { class: 'seat', onclick: () => { if (m.id !== app.me.id) seatMenu(m, iHost); } },
    h('span', { class: 'seatface' }, blob(m.avatar, 64), m.muted && h('span', { class: 'mutedmark' }, icon('micoff'))),
    h('span', {}, m.id === app.me.id ? 'Bạn' : m.nickname), m.host && h('small', {}, 'Chủ phòng'))));
}
const seatMenu = (m, iHost) => sheet(m.nickname, (close) => h('div', { class: 'menu' },
  h('button', { onclick: () => { close(); app.openProfile(m.id); } }, 'Xem hồ sơ'),
  iHost && h('button', { class: 'red', onclick: () => { close(); confirmSheet('Mời ra khỏi phòng?', `${m.nickname} sẽ không vào lại phòng này được.`, 'Mời ra', () => socket.emit('room-kick', { id: m.id })); } }, 'Mời ra khỏi phòng')));

socket.on('room-state', (room) => { if (now?.room?.ids) drawRoom(room); });
socket.on('room-left', ({ id }) => {
  if (!now?.peers) return;
  now.peers.get(id)?.close(); now.peers.delete(id);
  audioBox.querySelector(`[data-id="${id}"]`)?.remove();
});
socket.on('room-chat', ({ nickname, body }) => now?.room?.add(h('div', { class: 'msg theirs' }, h('small', {}, nickname), body)));
socket.on('room-signal', ({ from, data }) => {
  if (!now?.peers) return;
  const offer = data?.sdp?.type === 'offer';
  const p = offer ? roomPeer(from, false) : now.peers.get(from);
  p?.receive(data);
});
socket.on('room-kicked', () => { if (now?.room) { quit(false); toast('Bạn đã được mời ra khỏi phòng.'); } });

socket.on('disconnect', () => { ringing?.close(); if (now) { quit(false); toast('Mất kết nối, cuộc trò chuyện đã dừng.'); } });
