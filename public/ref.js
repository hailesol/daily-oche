// The referee. Every call is a recorded clip in /ref, so it sounds the same on every phone and works offline in the app.
const bridge = window.webkit?.messageHandlers?.oche;
let on = true, ctx, bus, turn = 0, playing = [], missed = null, stuck = false, talkT = 0, mic = false; const ears = new Set();
try { on = localStorage.getItem('daily-oche-voice') !== '0'; } catch {}
const clips = {};
const load = id => clips[id] ??= fetch('/ref/' + id + '.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b)).catch(() => { delete clips[id]; });
const session = () => { try { navigator.audioSession.type = mic ? 'play-and-record' : 'playback'; } catch {} }; // heard even with the silent switch on
function build() { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; session(); ctx = new A(); bus = ctx.createGain(); bus.connect(ctx.destination); stuck = false; const c = ctx; c.onstatechange = () => { if (c === ctx && c.state === 'running') late(); }; }
function wake() { // browsers only allow sound once the player has touched the screen
  if (bridge || !on) return;
  if (stuck) { try { ctx.close(); } catch {} ctx = null; }
  if (!ctx) { build(); if (!ctx) return; ['on', 'bust', '0'].forEach(load); }
  revive();
}
function revive() { // phones cut a page's sound when a camera opens, a call comes in or another app takes over, and some never give it back: then the next touch starts afresh
  if (bridge || !ctx) return; const c = ctx, t = c.currentTime;
  if (c.state !== 'running') c.resume().catch(() => {});
  setTimeout(() => { if (c === ctx && !document.hidden && c.currentTime === t) stuck = true; else if (c === ctx) stuck = false; }, 400);
}
const late = () => { const m = missed; missed = null; if (m && Date.now() - m.at < 4000) call(m.ids); };
for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, wake, { passive: true, capture: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) revive(); });
export { revive };
const talk = s => { clearTimeout(talkT); for (const f of ears) f(s > 0); if (s > 0) talkT = setTimeout(() => talk(0), s * 1000); };
export const onTalk = f => ears.add(f); // told true as he starts and false when he's done, so a microphone never scores what he says
export const usesMic = v => { mic = v; session(); if (!v) revive(); };
export const hush = () => { turn++; missed = null; for (const s of playing) try { s.stop(); } catch {} playing = []; talk(0); if (bridge) bridge.postMessage({ what: 'call', ids: [] }).catch(() => {}); };
export async function call(...ids) { // one after another; a new call cuts off the last
  ids = ids.flat().filter(x => x !== null && x !== undefined).map(String); window.ocheCalls?.push(ids);
  if (!on || !ids.length) return;
  if (bridge) { const mine = ++turn; talk(8); return void bridge.postMessage({ what: 'call', ids }).then(r => { if (mine === turn) talk((r?.seconds ?? 2) + .2); }, () => talk(0)); }
  if (!ctx) return; hush(); const mine = turn;
  if (ctx.state !== 'running') { missed = { ids, at: Date.now() }; talk(3); revive(); return; }
  talk(5); const all = await Promise.all(ids.map(load));
  if (mine !== turn) return;
  const play = (b, at) => { const s = ctx.createBufferSource(); s.buffer = b; s.connect(bus); s.start(at); playing.push(s); };
  const from = ctx.currentTime; let at = from + .03;
  for (const b of all) if (b) { play(b, at); at += b.duration + .12; }
  talk(at - from + .1); revive();
}
export const calling = () => on;
export function setCalling(v) { on = v; try { localStorage.setItem('daily-oche-voice', v ? '1' : '0'); } catch {} if (v) { wake(); setTimeout(() => call('on'), 60); } else hush(); }
