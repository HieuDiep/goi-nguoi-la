// Dựng DOM an toàn: mọi chữ đều đi qua text node, không ghép chuỗi HTML từ dữ liệu người dùng
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter(x => x != null && x !== false));
  return el;
}
const svg = (inner, box = '0 0 24 24') => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="${box}" aria-hidden="true">${inner}</svg>`;
  return t.content.firstChild;
};

const S = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  match: `<g ${S}><circle cx="8.5" cy="12" r="5.5"/><circle cx="15.5" cy="12" r="5.5"/></g>`,
  rooms: `<g ${S}><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></g>`,
  feed: `<g ${S}><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8 9h8M8 13h8M8 17h4"/></g>`,
  chat: `<g ${S}><path d="M4 6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-5 4v-4a2 2 0 0 1-2-2z"/></g>`,
  me: `<g ${S}><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/></g>`,
  heart: `<path fill="currentColor" d="M12 21S3 15 3 8.6A4.9 4.9 0 0 1 12 6a4.9 4.9 0 0 1 9 2.6C21 15 12 21 12 21z"/>`,
  phone: `<g ${S}><path d="M5 3h4l2 5-2.500 2a12 12 0 0 0 5.500 5.500L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/></g>`,
  hang: `<path fill="currentColor" d="M12 8c-5 0-9 2-10 5-.4 1.400.3 3 1.800 3h2.400c.9 0 1.600-.6 1.800-1.500l.3-1.700a13 13 0 0 1 7.400 0l.3 1.700c.2.9.9 1.500 1.800 1.500h2.400c1.500 0 2.200-1.600 1.800-3-1-3-5-5-10-5z"/>`,
  video: `<g ${S}><rect x="3" y="6" width="12" height="12" rx="3"/><path d="m15 11 6-3.500v9L15 13"/></g>`,
  mic: `<g ${S}><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></g>`,
  micoff: `<g ${S}><path d="M15 9V6a3 3 0 0 0-6 0v5M9 11a3 3 0 0 0 5 2M5 11a7 7 0 0 0 11 5.700M19 11a7 7 0 0 1-.6 2.800M12 18v3M4 3l16 18"/></g>`,
  filter: `<g ${S}><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></g>`,
  send: `<path fill="currentColor" d="M3 4.500 21.500 12 3 19.500l2.500-6L14 12l-8.500-1.500z"/>`,
  back: `<g ${S}><path d="m14 5-7 7 7 7"/></g>`,
  close: `<g ${S}><path d="m6 6 12 12M18 6 6 18"/></g>`,
  more: `<g fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g>`,
  flag: `<g ${S}><path d="M5 21V4h13l-3 4.500L18 13H5"/></g>`,
  plus: `<g ${S}><path d="M12 5v14M5 12h14"/></g>`,
  dice: `<g ${S}><rect x="4" y="4" width="16" height="16" rx="4"/></g><g fill="currentColor"><circle cx="9" cy="9" r="1.500"/><circle cx="15" cy="15" r="1.500"/><circle cx="12" cy="12" r="1.500"/></g>`,
};
export const icon = (name) => { const s = svg(ICONS[name]); s.classList.add('ic'); return s; };

// ----- Avatar: hình khối + màu + nét mặt, không cần ảnh thật -----
export const AVATAR = { s: 6, c: 8, f: 6 };
const COLORS = ['#FFC93C', '#5AD1B0', '#B7A4FF', '#FF9B85', '#7CC4FF', '#F7A8D0', '#B5D95B', '#F3EAD7'];
const SHAPES = [
  'M50 6C78 6 95 24 94 52S76 95 50 95 6 80 6 52 22 6 50 6Z',
  'M50 5C60 5 66 14 76 16S95 30 93 42 98 62 90 72 76 84 68 92 44 96 34 91 14 84 10 72 2 50 8 40 14 22 26 17 40 5 50 5Z',
  'M50 6C76 6 90 24 90 48V90C90 97 82 97 78 91S68 86 63 92 54 98 49 92 38 86 34 92 24 97 20 92 10 97 10 89V48C10 24 24 6 50 6Z',
  'M20 8C28 8 34 20 40 22H60C66 20 72 8 80 8S94 34 94 56 76 95 50 95 6 78 6 56 12 8 20 8Z',
  'M28 8H72C88 8 94 16 94 32V70C94 88 86 94 70 94H30C14 94 6 88 6 70V32C6 16 12 8 28 8Z',
  'M50 3C56 3 92 44 92 62S74 96 50 96 8 80 8 62 44 3 50 3Z',
];
const INK = '#1B2440', L = `fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"`;
const dot = (x) => `<circle cx="${x}" cy="50" r="5.500" fill="${INK}"/>`;
const FACES = [
  dot(36) + dot(64) + `<path d="M40 65q10 9 20 0" ${L}/>`,
  `<path d="M29 52q7-8 14 0M57 52q7-8 14 0M40 64q10 11 20 0" ${L}/>`,
  dot(36) + `<path d="M57 50h14M42 67h14" ${L}/>`,
  `<path d="M29 49q7 7 14 0M57 49q7 7 14 0M46 67h8" ${L}/>`,
  dot(36) + dot(64) + `<ellipse cx="50" cy="69" rx="6" ry="7" fill="${INK}"/>`,
  dot(36) + dot(64) + `<path d="M36 64h28q-2 14-14 14T36 64Z" fill="${INK}"/>`,
];
export function blob(a, size = 48) {
  const s = svg(`<path d="${SHAPES[a?.s] || SHAPES[0]}" fill="${COLORS[a?.c] || COLORS[0]}"/>${FACES[a?.f] || FACES[0]}`, '0 0 100 100');
  s.classList.add('blob');
  s.style.width = s.style.height = size + 'px';
  return s;
}
export const randomAvatar = () => Object.fromEntries(Object.entries(AVATAR).map(([k, n]) => [k, Math.floor(Math.random() * n)]));

export function avatarEditor(value, onchange) {
  const box = h('div', { class: 'avedit' });
  const step = (k, d) => { value = { ...value, [k]: (value[k] + d + AVATAR[k]) % AVATAR[k] }; onchange(value); draw(); };
  const row = (k, name) => h('div', { class: 'avrow' },
    h('button', { type: 'button', class: 'round sm', 'aria-label': name + ' trước', onclick: () => step(k, -1) }, icon('back')),
    h('span', {}, name),
    h('button', { type: 'button', class: 'round sm flip', 'aria-label': name + ' sau', onclick: () => step(k, 1) }, icon('back')));
  const draw = () => box.replaceChildren(blob(value, 108), h('div', { class: 'avrows' }, row('s', 'Dáng'), row('c', 'Màu'), row('f', 'Mặt')));
  draw();
  return box;
}

// ----- Thông báo, bảng trượt -----
export function toast(text, onclick) {
  const t = h('button', { class: 'toast', type: 'button', onclick: () => { t.remove(); onclick?.(); } }, text);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 4500);
}
export function sheet(title, build) {
  const from = document.activeElement;
  const close = () => { wrap.remove(); removeEventListener('keydown', esc); from?.isConnected && from.focus(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const body = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' },
    h('header', {}, h('h2', {}, title), h('button', { class: 'round sm', 'aria-label': 'Đóng', onclick: () => close() }, icon('close'))));
  const wrap = h('div', { class: 'scrim', onclick: (e) => { if (e.target === wrap) close(); } }, body);
  body.append(...[build(close)].flat());
  document.getElementById('layer').append(wrap);
  addEventListener('keydown', esc);
  body.focus();
  return close;
}
export const confirmSheet = (title, text, action, run) => sheet(title, (close) => [
  h('p', {}, text),
  h('div', { class: 'two' },
    h('button', { class: 'btn soft', onclick: close }, 'Thôi'),
    h('button', { class: 'btn danger', onclick: () => { close(); run(); } }, action))]);

const REASONS = ['Quấy rối, xúc phạm', 'Nội dung tình dục', 'Lừa đảo, xin tiền', 'Có vẻ dưới 18 tuổi', 'Lý do khác'];
export const reportSheet = (note, send) => sheet('Báo cáo', (close) => [
  h('p', { class: 'dim' }, note),
  h('div', { class: 'menu' }, REASONS.map(r => h('button', { onclick: () => { close(); send(r); } }, r)))]);

export const chips = (options, chosen, { single, name } = {}) => {
  const set = new Set(chosen);
  const box = h('div', { class: 'chips', role: 'group', 'aria-label': name });
  const draw = () => box.replaceChildren(...options.map(([v, label]) => h('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(set.has(v)),
    onclick: () => { if (single) { set.clear(); set.add(v); } else set.has(v) ? set.delete(v) : set.add(v); draw(); box.children[options.findIndex(o => o[0] === v)].focus(); },
  }, label)));
  draw();
  box.values = () => [...set];
  return box;
};

export const GENDER = { nam: 'Nam', nu: 'Nữ', khac: 'Khác' };
export const REGION = { bac: 'Miền Bắc', trung: 'Miền Trung', nam: 'Miền Nam' };
export const INTERESTS = ['Âm nhạc', 'Phim', 'Game', 'Du lịch', 'Nấu ăn', 'Đọc sách', 'Thể thao', 'Anime', 'Thú cưng', 'Cà phê', 'Công nghệ', 'Tâm sự khuya'];
export const facts = (u) => [GENDER[u.gender], u.age + ' tuổi', REGION[u.region], u.km != null && `cách ${u.km} km`].filter(Boolean).join(', ');
export function ago(at) {
  const m = Math.floor((Date.now() - new Date(at)) / 60e3);
  if (m < 1) return 'vừa xong';
  if (m < 60) return m + ' phút trước';
  if (m < 1440) return Math.floor(m / 60) + ' giờ trước';
  if (m < 10080) return Math.floor(m / 1440) + ' ngày trước';
  return new Date(at).toLocaleDateString('vi-VN');
}
export const bubble = (body, mine) => h('div', { class: 'msg ' + (mine ? 'mine' : 'theirs') }, body);
export const sys = (body) => h('div', { class: 'sys' }, body);
export function composer(placeholder, max, send) {
  const input = h('input', { placeholder, 'aria-label': placeholder, maxlength: String(max), autocomplete: 'off', enterkeyhint: 'send' });
  const form = h('form', { class: 'composer', onsubmit: async (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    input.value = '';
    try { await send(v); } catch (err) { input.value ||= v; toast(err.message); }
  } }, input, h('button', { class: 'round ink', 'aria-label': 'Gửi' }, icon('send')));
  form.input = input;
  return form;
}
