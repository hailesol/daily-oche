// Auto-scoring for every game but the daily one: a camera on this device, or a second phone, tablet or webcam joined by a code.
// It reports where the darts are. What they mean is up to the game (see local.js), and pictures never leave the device that took them.
import { bed } from './rules.js';
import { watch } from './watch.js';
import { warmUp } from './spot.js';
const near = (a, b, by) => Math.hypot(a[0] - b[0], a[1] - b[1]) < by;

/* ---- opening a camera on this device ---- */
async function openCam(video, pick, id) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
  video.srcObject?.getTracks().forEach(t => t.stop());
  const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(id ? { deviceId: { exact: id } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 1920 }, height: { ideal: 1080 } } });
  video.srcObject = s; await video.play();
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'), now = s.getVideoTracks()[0]?.getSettings().deviceId;
  pick.hidden = cams.length < 2; pick.replaceChildren(...cams.map((c, i) => { const o = document.createElement('option'); o.textContent = c.label || `Camera ${i + 1}`; o.value = c.deviceId; o.selected = c.deviceId === now; return o; }));
}
const closeCam = video => { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; };

/* ---- the line between the two devices ---- */
function line(site, code, key, on) {
  let ws, gone = false, heard = Date.now(), t;
  const join = () => { if (gone) return; const s = ws = new WebSocket(`${site.replace(/^http/, 'ws')}/api/link/live?code=${code}&key=${key}`); s.onopen = () => heard = Date.now(); s.onmessage = e => { heard = Date.now(); if (e.data !== 'pong') try { on(JSON.parse(e.data)); } catch {} }; s.onclose = () => { if (ws === s && !gone) { on({ t: 'drop' }); t = setTimeout(join, 2000); } }; };
  const beat = setInterval(() => { if (ws?.readyState === 1) ws.send('ping'); if (Date.now() - heard > 25000) { heard = Date.now(); ws?.close(); } }, 9000); join();
  return { send: m => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true), end: () => { gone = true; clearTimeout(t); clearInterval(beat); ws?.close(); } };
}

export function cameras({ $, el, call, share, toast, buzz, say, site, openFix, game, quiet = () => {} }) {
  let mode = null, eye = null, far = null, inBoard = null, order = [], peak = null, scored = false, off = 0, last = null, ghosts = [], ghostT = 0, busy = false, loose = false, farOn = false, done = { darts: [], at: 0 }, url = '', shown = '', seesBoard = false;
  const names = l => l.map(m => bed(...m)[0]), status = t => { $('eyeMsg').textContent = t; show(); };
  function show() { const s = { t: 'show', ...game.screen(), msg: $('eyeMsg').textContent }, k = JSON.stringify(s); if (far && k !== shown && k.length < 780) { if (far.send(s)) shown = k; } }
  function reset() { inBoard = peak = last = null; order = []; loose = false; scored = false; off = 0; ghosts = []; clearTimeout(ghostT); }

  /* ---- what the camera sees, turned into visits ---- */
  const on = { found() { seesBoard = true; draw(); if (!inBoard) idle(); }, lost() { seesBoard = false; draw(); status("I can't see your board. Get all of it in view, with the 20 at the top and good light on it."); }, trouble() { status('The dart spotter is still loading. Trying again…'); }, board: seen };
  function idle() { const m = game.mode(); status(m === 'each' ? 'One dart each, as near the bull as you can.' : m ? 'Throw when you like.' : game.waiting()); }
  async function seen(b) {
    clearTimeout(ghostT); if (!mode || busy) return; if (!seesBoard) { seesBoard = true; }
    ghosts = ghosts.filter(g => b.darts.some(d => near(d, g, 6))); b = { ...b, darts: b.darts.filter(d => !ghosts.some(g => near(d, g, 6))) };
    const n = b.darts.length, old = order; order = []; for (const o of old) { const d = b.darts.filter(d => !order.includes(d) && near(d, o, 8)).sort((p, q) => Math.hypot(p[0] - o[0], p[1] - o[1]) - Math.hypot(q[0] - o[0], q[1] - o[1]))[0]; if (d) order.push(d); } // keep them in the order they landed
    const fresh = b.darts.filter(d => !order.includes(d)); order.push(...fresh); if (!n) loose = false; else if (fresh.length) loose = fresh.length > 1; // loose: two came in at once, so nobody knows which was last
    inBoard = n ? { ...b, darts: [...order] } : null;
    const m = game.mode();
    if (m === 'each') { scored = n > 0; peak = null; if (fresh.length === 1) { if (b.sure) { buzz(20); game.dart(fresh[0]); } else { draw(); return status("I'm not certain where that landed. Tap it on the board."); } } draw(); return idle(); }
    if (!scored && n && n === done.darts.length && Date.now() - done.at < 9000 && order.every(d => done.darts.some(g => near(d, g, 4)))) scored = true; // an arm was in the way: these are already in
    if (scored && n === 1 && last?.darts.length > 1) ghostT = setTimeout(() => { ghosts.push(...b.darts); eye?.again(); }, 7000);
    if (!n) { if (m && peak && !scored) await commit(peak, false); off = 0; peak = null; scored = false; draw(); return idle(); } // darts out: that visit is over
    if (!m || scored) return draw();
    if (peak && n < peak.darts.length) return draw(); peak = { ...inBoard, loose }; read(inBoard, n === old.length && b.change > 2);
  }
  function read(b, odd) { // what this visit comes to so far
    const r = game.read(b.darts, off, b.loose ?? loose), check = "I'm not certain about this one. Check it before you pull your darts."; draw();
    if (r.now) { if (b.sure) return commit(b, false); status(`${r.msg} ${check}`); return say('check'); }
    if (r.full) { status(`${r.msg} ${b.sure ? 'Pull your darts to save it, or fix it first.' : check}`); if (b.sure) { if (r.call) say(r.call); if (peak) peak.said = !!r.call; b.said = !!r.call; } else say('check'); return; }
    status(odd ? "Something changed, but I still see the same darts. If I've missed one, fix it." : r.msg);
  }
  async function commit(b, hand) {
    if (busy || scored && !hand) return; busy = true; const missed = off; scored = b.darts.length > 0; done = { darts: b.darts, at: Date.now() };
    for (let i = 0; !game.commit(b.darts, missed, hand || (b.loose ?? loose), !!b.said); i++) { if (!mode || i > 20 || !game.mode()) { busy = false; scored = false; return draw(); } status("Couldn't send that. Trying again…"); await new Promise(r => setTimeout(r, 1500)); }
    last = { ...b, off: missed }; busy = false; off = 0; peak = null; eye?.again(); draw(); if (scored) status('Saved. Pull your darts.'); else idle();
  }
  function miss() { const b = inBoard ?? peak; if (!game.mode() || scored) return; off++; if (b) return read(b); draw(); if (off >= 3) return commit({ darts: [] }, false); status(`${off} off the board.`); }
  async function fix() { // put right what it thinks it saw, even just after it was saved
    let b = inBoard ?? peak; const back = scored || !b && last; if (back) { b = last; if (!b) return; if (busy) return; busy = true; const ok = await game.undo(); busy = false; if (!ok) return toast("That one can't be changed now."); scored = false; last = null; off = b.off || 0; }
    if (!b) return; const held = !!inBoard; openFix(b, async m => { if (!m && !back) return; const d = m ?? b.darts; off = Math.min(off, 3 - d.length); await commit({ ...b, darts: d, said: false }, !!m); if (!held) { scored = false; done = { darts: [], at: 0 }; } draw(); });
  }
  function draw() {
    const on_ = !!mode, m = on_ && game.mode(); $('local').classList.toggle('eyed', on_); $('eye').hidden = !on_ || game.over(); $('locCam').setAttribute('aria-pressed', on_); if (!on_) return;
    $('eyeView').classList.toggle('ok', seesBoard); $('eyeFar').hidden = mode !== 'far'; $('eyeCam').hidden = mode === 'far'; $('eyeFar').textContent = farOn ? 'Linked camera' : 'Waiting for the linked camera';
    const d = scored || m !== 'visit' ? [] : [...names((inBoard ?? peak)?.darts ?? []), ...Array(off).fill('Miss')]; $('eyeDarts').replaceChildren(...[0, 1, 2].map(k => el('li', d[k] ?? '', d[k] ? 'in' : ''))); $('eyeDarts').hidden = $('eyeBtns').hidden = game.tossing(); $('eye').classList.toggle('slim', game.tossing());
    $('eyeFix').textContent = scored || !inBoard && !peak && last ? 'Undo and fix' : 'Fix it'; $('eyeFix').disabled = m === 'each' || !(inBoard || peak || last); $('eyeMiss').disabled = m !== 'visit' || scored || d.length >= 3; show();
  }

  /* ---- starting and stopping ---- */
  async function here(id) {
    if (mode === 'far') stop(); mode = 'here'; if (!id) reset(); draw(); status('Opening the camera…'); warmUp(); eye?.stop(); eye = null;
    try { await openCam($('eyeCam'), $('eyePick'), id); if (mode !== 'here') return closeCam($('eyeCam')); seesBoard = false; eye = watch($('eyeCam'), on); status('Looking for your board…'); } catch { if (mode === 'here') status("The camera didn't open. Allow it in your browser's settings, then try again."); }
    draw();
  }
  function stop() { if (!mode) return; mode = null; eye?.stop(); eye = null; far?.send({ t: 'stop' }); far?.end(); far = null; farOn = false; closeCam($('eyeCam')); $('eyePick').hidden = true; reset(); shown = ''; draw(); }
  async function there() { // shows a code for the other device
    $('eyeChoose').hidden = true; $('eyePair').hidden = false; $('eyeQr').replaceChildren(); $('eyeCode').textContent = ''; $('eyeWait').textContent = 'Getting a code…';
    try {
      const { code, key } = await call('link', {}); url = `${site}/?eye=${code}`; if (!$('eyeAsk').open) return;
      if (!window.qrcode) await new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src: 'vendor/qrcode-1.4.4.js', onload: ok, onerror: no })));
      const q = window.qrcode(0, 'M'); q.addData(url); q.make(); $('eyeQr').innerHTML = q.createSvgTag({ scalable: true, margin: 0 }); $('eyeCode').textContent = code; $('eyeSite').textContent = `${site.replace(/^https?:\/\//, '')}/cam`; $('eyeWait').textContent = 'Waiting for the other device. The code lasts fifteen minutes.';
      stop(); mode = 'far'; reset(); seesBoard = false; eye = { stop() {}, again: () => far?.send({ t: 'again' }) };
      far = line(site, code, key, d => { if (d.t === 'here' || d.t === 'drop') { const was = farOn; farOn = d.t === 'here' && !!d.eye; if (farOn && !was) { shown = ''; if ($('eyeAsk').open) $('eyeAsk').close('linked'); toast('Camera linked. Just throw.'); status('Looking for your board…'); } else if (was && !farOn) { seesBoard = false; status('The linked camera has dropped off. Keep its screen on and it will come back.'); } draw(); }
        else if (d.t === 'board' && Array.isArray(d.darts)) seen({ darts: d.darts.slice(0, 3).filter(m => Array.isArray(m) && m.length === 2 && m.every(Number.isFinite)), sure: d.sure === true, change: +d.change || 0 }); else if (on[d.t] && d.t !== 'board') on[d.t](); }); draw(); status('Waiting for the linked camera.');
    } catch (e) { $('eyeWait').textContent = e.message || "Couldn't make a code. Try again."; }
  }
  function ask() { quiet(); if (mode) { stop(); return toast('Camera off', 1500); } $('eyeChoose').hidden = false; $('eyePair').hidden = true; $('eyeAsk').showModal(); }
  $('locCam').onclick = () => { buzz(8); ask(); }; $('eyeHere').onclick = () => { $('eyeAsk').close('here'); here(); }; $('eyeThere').onclick = there; $('eyeNo').onclick = () => $('eyeAsk').close(); $('eyeSend').onclick = () => share('Open this on the device that will watch the board', url);
  $('eyeAsk').addEventListener('close', () => { if (mode === 'far' && !farOn) stop(); });
  $('eyePick').onchange = e => here(e.target.value); $('eyeFix').onclick = fix; $('eyeMiss').onclick = miss; $('eyeStop').onclick = () => { stop(); toast('Camera off', 1500); };
  return { stop, on: () => !!mode, ask, here, turn: () => { if (!mode) return; draw(); if (busy) return; if (!game.mode()) idle(); else if (game.mode() === 'visit' && inBoard && !scored) { peak = inBoard; read(inBoard); } else if (!inBoard) idle(); }, // whose go it is has changed
    refused: () => { if (mode && inBoard && scored) { scored = false; peak = { ...inBoard, loose }; draw(); } } };
}

/* ---- this device is the camera for a game on another one ---- */
export function beCamera({ $, call, site, say }) {
  let eye = null, far = null, lock = null, wide = false;
  const msg = t => $('lensMsg').textContent = t, awake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch {} };
  async function cam(id) { eye?.stop(); await openCam($('lensCam'), $('lensPick'), id); const tell = t => () => far?.send({ t }); eye = watch($('lensCam'), { found() { $('lensView').classList.add('ok'); tell('found')(); }, lost() { $('lensView').classList.remove('ok'); tell('lost')(); msg("I can't see your board. Get all of it in view, with the 20 at the top."); }, trouble: tell('trouble'), board: b => { $('lensView').classList.add('ok'); far?.send({ t: 'board', darts: b.darts, sure: b.sure, change: b.change }); } }); }
  async function join(code) {
    msg('Linking…'); let r; try { r = await call('link/claim', { code }); } catch (e) { $('lensForm').hidden = false; $('lensNote').textContent = e.message; return; }
    $('lensForm').hidden = true; $('lensOn').hidden = false; warmUp(); awake(); document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });
    far = line(site, r.code, r.key, d => { if (d.t === 'show') { $('lensTop').textContent = d.top ?? ''; $('lensBig').textContent = d.big ?? ''; if (d.msg) msg(d.msg); } else if (d.t === 'again') eye?.again(); else if (d.t === 'here') { if (!d.game) msg('Waiting for the game…'); else if (!wide) { wide = true; eye?.again(); } if (!d.game) wide = false; } else if (d.t === 'stop') { eye?.stop(); far.end(); closeCam($('lensCam')); lock?.release?.(); $('lensBig').textContent = ''; $('lensTop').textContent = 'Camera off'; msg('The game has finished with this camera. You can close this page.'); } });
    try { await cam(); msg('Looking for your board…'); } catch { msg("The camera didn't open. Allow it in your browser's settings, then refresh this page and get a new code."); }
  }
  $('lensPick').onchange = e => cam(e.target.value).catch(() => msg("That camera didn't open. Pick another."));
  $('lensForm').onsubmit = e => { e.preventDefault(); const c = $('lensCode').value.trim(); if (c) join(c); };
  return { start(code) { $('lensPage').hidden = false; if (code) join(code); else $('lensForm').hidden = false; } };
}
