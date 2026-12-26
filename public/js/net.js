// Gọi API, socket và WebRTC
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch { throw new Error('Không có mạng. Bạn kiểm tra kết nối rồi thử lại.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'Máy chủ gặp lỗi, bạn thử lại sau.'), { status: res.status });
  return json;
}

export const socket = io({ autoConnect: false });
export async function ask(ev, data = {}) {
  let r;
  try { r = await socket.timeout(8000).emitWithAck(ev, data); } catch { throw new Error('Máy chủ chưa trả lời, bạn thử lại.'); }
  if (r?.error) throw new Error(r.error);
  return r;
}

let ice = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
fetch('/ice-config').then(r => r.json()).then(c => { ice = c; }).catch(() => {});

export async function openMedia(video) {
  if (!navigator.mediaDevices) throw new Error('Trình duyệt này không gọi được. Hãy mở app bằng địa chỉ https.');
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video && { facingMode: 'user' } });
  } catch (e) {
    if (e.name === 'NotFoundError') throw new Error(video ? 'Máy này không có micro hoặc camera.' : 'Máy này không có micro.');
    throw new Error(`Bạn cần cho phép dùng micro${video ? ' và camera' : ''} để gọi.`);
  }
}
export const closeMedia = (stream) => stream?.getTracks().forEach(t => t.stop());

// Một kết nối tới một người. Tín hiệu được xử lý lần lượt để ICE không tới trước SDP.
export class Peer {
  constructor({ stream, initiator, send, onstream, onstate }) {
    const pc = this.pc = new RTCPeerConnection(ice);
    this.send = send;
    this.chain = Promise.resolve();
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => { if (e.candidate) send({ candidate: e.candidate }); };
    pc.ontrack = (e) => onstream(e.streams[0]);
    pc.onconnectionstatechange = () => onstate?.(pc.connectionState);
    if (initiator) this.run(async () => { await pc.setLocalDescription(await pc.createOffer()); send({ sdp: pc.localDescription }); });
  }
  run(fn) {
    this.chain = this.chain.then(() => this.closed ? null : fn()).catch(e => { if (!this.closed) console.warn('WebRTC:', e.message); });
  }
  receive(d) {
    const pc = this.pc;
    this.run(async () => {
      if (d.sdp) {
        await pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); this.send({ sdp: pc.localDescription }); }
      } else if (d.candidate) await pc.addIceCandidate(d.candidate);
    });
  }
  close() { this.closed = true; this.pc.onconnectionstatechange = null; this.pc.close(); }
}
