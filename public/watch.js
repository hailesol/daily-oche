// Hands-free scoring: watches a fixed camera and reports what is in the board.
// Moving pictures are ignored. Once the scene is still, the model looks from slightly different framings and combines what it saw.
import {bed} from './rules.js';
import {look, project} from './spot.js';
const SIDE = 640, T = 48;
const ctx = n => Object.assign(document.createElement('canvas'), {width: n, height: n}).getContext('2d', {willReadFrequently: true});
const label = darts => darts.map(d => bed(...d)[0]).sort().join();

const SHIFTS = [[1, 0, 0], [.93, .02, -.01], [1.08, -.02, .02], [1, .03, .03], [1.15, 0, -.02]];
// Puts several looks together: a dart has to turn up, on average, with enough confidence.
export function merge(looks) {
  const c = [];
  looks.forEach((l, k) => l.forEach(d => {
    let b = c.find(q => !q.from.has(k) && Math.hypot(q.x / q.w - d.tip[0], q.y / q.w - d.tip[1]) < 7);
    if (!b) c.push(b = {x: 0, y: 0, w: 0, from: new Set()});
    b.x += d.tip[0] * d.sure; b.y += d.tip[1] * d.sure; b.w += d.sure; b.from.add(k);
  }));
  return c.map(b => ({tip: [b.x / b.w, b.y / b.w], sure: b.w / looks.length})).filter(d => d.sure >= .4).sort((a, b) => b.sure - a.sure).slice(0, 3).map(d => d.tip.map(v => Math.round(v * 10) / 10));
}
// Three matching looks settle it; otherwise five, and it's only sure if four of them match.
export function verdict(looks) {
  if (looks.length < 3) return null;
  const darts = merge(looks), key = label(darts), agree = looks.filter(l => label(l.filter(d => d.sure >= .3).slice(0, 3).map(d => d.tip)) === key).length;
  return agree === looks.length ? {darts, sure: true} : looks.length < 5 ? null : {darts, sure: agree >= 4};
}

export function watch(video, on) {
  const small = ctx(T), big = ctx(SIDE);
  let crop = null, tries = 0, last = null, calm = null, stillSince = 0, votes = [], settled = false, busy = false, stopped = false, seen = null;
  const full = () => Math.min(video.videoWidth, video.videoHeight);
  // Where to look: the middle first, then closer in, then the ends, until the board turns up.
  function guess(i) {
    const W = video.videoWidth, H = video.videoHeight, s = full(), wide = W > H, mid = [W / 2, H / 2, s];
    return [mid, [W / 2, H / 2, s * .62], wide ? [s / 2, H / 2, s] : [W / 2, s / 2, s], wide ? [W - s / 2, H / 2, s] : [W / 2, H - s / 2, s], [W / 2, H / 2, s * .42]][i % 5];
  }
  function grab(c, n, [k, dx, dy] = SHIFTS[0]) { let [x, y, s] = crop; x += dx * s; y += dy * s; s *= k; c.fillStyle = '#000'; c.fillRect(0, 0, n, n); c.drawImage(video, x - s / 2, y - s / 2, s, s, 0, 0, n, n); return c.getImageData(0, 0, n, n); }
  function grey() { const d = grab(small, T).data, g = new Float32Array(T * T); for (let i = 0; i < g.length; i++) g[i] = .3 * d[i * 4] + .6 * d[i * 4 + 1] + .1 * d[i * 4 + 2]; return g; }
  const moved = (a, b, by) => { let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > by) n++; return n; };
  function aimAt(h) { // follow the board, so it always fills about three quarters of the picture
    const e = [[0, -170], [0, 170], [-170, 0], [170, 0]].map(p => project(h, ...p)), [x, y, s] = crop;
    const cx = x + ((e[0][0] + e[1][0] + e[2][0] + e[3][0]) / 4 - .5) * s, cy = y + ((e[0][1] + e[1][1] + e[2][1] + e[3][1]) / 4 - .5) * s;
    const size = Math.max(Math.hypot(e[0][0] - e[1][0], e[0][1] - e[1][1]), Math.hypot(e[2][0] - e[3][0], e[2][1] - e[3][1])) * s / .76;
    if (Math.abs(size / s - 1) < .1 && Math.hypot(cx - x, cy - y) < s * .05) return false;
    crop = [cx, cy, size]; last = calm = null; votes = []; settled = false; stillSince = 0; return true;
  }
  async function step() {
    if (stopped || busy || !full()) return;
    crop ??= guess(tries); const now = performance.now(), g = grey();
    if (last && moved(g, last, 22) > 5) { stillSince = 0; votes = []; settled = false; on.moving?.(); } else if (!stillSince) stillSince = now;
    last = g;
    if (!stillSince || now - stillSince < 450) return;
    if (settled && calm && moved(g, calm, 16) <= 2) return; // nothing new since the last answer
    busy = true;
    try {
      const im = grab(big, SIDE, SHIFTS[votes.length]), copy = new Uint8ClampedArray(im.data), r = await look(im.data);
      if (stopped) return;
      if (!r) { votes = []; if (!seen || ++tries > 3) { crop = guess(seen ? tries : ++tries); last = null; stillSince = 0; seen = null; on.lost?.(); } return; }
      if (seen === null) { seen = 1; on.found?.(); } tries = 0;
      if (!votes.length && aimAt(r.h)) return;
      votes.push({darts: r.darts.filter(d => Math.hypot(...d.tip) <= 172), h: r.h, pixels: copy});
      const v = verdict(votes.map(q => q.darts)); if (!v) return;
      const best = {...votes[0], ...v}, change = calm ? moved(grey(), calm, 16) : 0;
      settled = true; votes = []; calm = grey(); on.board?.({...best, change});
    } catch { on.trouble?.(); } finally { busy = false; }
  }
  const t = setInterval(step, 160);
  return {stop() { stopped = true; clearInterval(t); }, again() { settled = false; calm = null; votes = []; }};
}
