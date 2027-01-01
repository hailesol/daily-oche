// The referee. Every call is a recorded clip in /ref, so it sounds the same on every phone and works offline in the app.
const bridge = window.webkit?.messageHandlers?.oche;
let on = true, ctx, bus, turn = 0, playing = [];
try { on = localStorage.getItem('daily-oche-voice') !== '0'; } catch {}
const clips = {};
const load = id => clips[id] ??= fetch('/ref/' + id + '.mp3').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b)).catch(() => { delete clips[id]; });
function wake() { // browsers only allow sound once the player has touched the screen
  if (bridge || !on) return;
  if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { navigator.audioSession.type = 'playback'; } catch {} ctx = new A(); bus = ctx.createGain(); bus.connect(ctx.destination); ['on', 'bust', '0'].forEach(load); }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, wake, { passive: true });
export const hush = () => { turn++; for (const s of playing) try { s.stop(); } catch {} playing = []; if (bridge) bridge.postMessage({ what: 'call', ids: [] }).catch(() => {}); };
export async function call(...ids) { // one after another; a new call cuts off the last
  ids = ids.flat().filter(x => x !== null && x !== undefined).map(String); window.ocheCalls?.push(ids);
  if (!on || !ids.length) return;
  const crowd = ids.includes('180') || ids.includes('match');
  if (bridge) return void bridge.postMessage({ what: 'call', ids, crowd }).catch(() => {});
  if (!ctx) return; hush(); const mine = turn, all = await Promise.all([...ids.map(load), crowd && load('crowd')]);
  if (mine !== turn) return;
  const play = (b, at, loud = 1) => { const s = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = loud; s.buffer = b; s.connect(g).connect(bus); s.start(at); playing.push(s); };
  let at = ctx.currentTime + .03; const extra = all.pop();
  for (const b of all) if (b) { play(b, at); if (extra && b === all[0]) play(extra, at + b.duration * .55, .7); at += b.duration + .12; }
}
export const calling = () => on;
export function setCalling(v) { on = v; try { localStorage.setItem('daily-oche-voice', v ? '1' : '0'); } catch {} if (v) { wake(); setTimeout(() => call('on'), 60); } else hush(); }
