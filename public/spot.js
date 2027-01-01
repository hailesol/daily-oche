// Turns the model's output into dart positions in mm from the bull.
import { HALF, fits } from './rules.js';
const G = 160, polar = (r, a) => [r * Math.sin(a * Math.PI / 180), -r * Math.cos(a * Math.PI / 180)];
const CORNERS = [polar(170, -9), polar(170, 171), polar(170, 261), polar(170, 81)]; // where the model looks for the board: 5/20, 17/3, 8/11 and 13/6 wires

function points(peaks, offsets, channel, max, least) { // strongest first, as fractions of the picture
  const at = channel * G * G, l = [];
  for (let i = 0; i < G * G; i++) if (peaks[at + i] >= least) l.push(i);
  return l.sort((a, b) => peaks[at + b] - peaks[at + a]).slice(0, max).map(i => ({ x: (i % G + offsets[i]) / G, y: ((i / G | 0) + offsets[G * G + i]) / G, sure: peaks[at + i] }));
}
export const project = (h, x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
function homography(from, to) { // the perspective map taking four points to four others
  const m = from.flatMap(([x, y], i) => { const [u, v] = to[i]; return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]]; });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]; }
  }
  return m.map((r, i) => r[8] / r[i]);
}
// Returns null when there is no believable board; otherwise the darts, and the map from mm to picture fractions.
export function decode({ peaks, offsets }) {
  const c = [0, 1, 2, 3].map(k => points(peaks, offsets, k, 1, .2)[0]);
  if (c.some(p => !p)) return null;
  const px = c.map(p => [p.x, p.y]), [top, bottom, left, right] = px, far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const a = far(top, bottom), b = far(left, right), turn = (right[0] - left[0]) * (bottom[1] - top[1]) - (right[1] - left[1]) * (bottom[0] - top[0]);
  if (Math.min(a, b) < .35 || Math.min(a, b) / Math.max(a, b) < .6 || turn <= 0) return null; // too small, too side-on, or mirrored
  const h = homography(CORNERS, px), back = homography(px, CORNERS); if (!h || !back) return null;
  const darts = points(peaks, offsets, 4, 12, .12).map(d => ({ tip: project(back, d.x, d.y), sure: Math.min(.99, d.sure) })).filter(d => Math.hypot(...d.tip) <= 174);
  const apart = darts.filter((d, i) => !darts.slice(0, i).some(o => Math.hypot(o.tip[0] - d.tip[0], o.tip[1] - d.tip[1]) < (d.sure > .5 ? 3 : 9))); // one point, one mark, unless a tight group is clear
  return { h, darts: apart.slice(0, 6) };
}
// The claimed score settles doubts: of the likely darts, take the most convincing one to three that make it.
// If none do, show the most likely ones as they are, for the player to fix.
export function choose(darts, claim, works = fits) {
  const odds = d => Math.log(d.sure / (1 - d.sure)); let best = null, top = -Infinity;
  for (let m = 1; m < 1 << darts.length; m++) {
    const set = darts.filter((_, i) => m >> i & 1); if (set.length > 3 || !works(set.map(d => d.tip), claim)) continue;
    const v = darts.reduce((s, d, i) => s + (m >> i & 1 ? odds(d) : -odds(d)), 0); if (v > top) { top = v; best = set; }
  }
  return best ?? darts.filter(d => d.sure >= .3).slice(0, 3);
}
// Redraws the photo square-on, so a position in it reads straight off in mm.
export function flatten(img, size, h) {
  const o = new Uint8ClampedArray(size * size * 4), k = 2 * HALF / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [X, Y] = project(h, (x + .5) * k - HALF, (y + .5) * k - HALF), a = Math.floor(X * size - .5), b = Math.floor(Y * size - .5), q = (y * size + x) * 4;
    o[q + 3] = 255; if (a < 0 || b < 0 || a >= size - 1 || b >= size - 1) continue;
    const u = X * size - .5 - a, v = Y * size - .5 - b, m = (b * size + a) * 4, n = m + size * 4;
    for (let c = 0; c < 3; c++) o[q + c] = (img[m + c] * (1 - u) + img[m + 4 + c] * u) * (1 - v) + (img[n + c] * (1 - u) + img[n + 4 + c] * u) * v;
  }
  return o;
}
// The worker, started once and kept.
let worker, n = 0; const waiting = new Map();
function ask(pixels) {
  if (!worker) { worker = new Worker(new URL('./spot-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); data.error ? w?.[1](new Error(data.error)) : w?.[0](data); };
    worker.onerror = () => { for (const w of waiting.values()) w[1](new Error('worker')); waiting.clear(); worker = null; }; }
  return new Promise((ok, no) => { const id = ++n; waiting.set(id, [ok, no]); worker.postMessage({ id, pixels }, pixels ? [pixels.buffer] : []); });
}
export const warmUp = () => ask().catch(() => {});
export const look = async pixels => decode(await ask(pixels));
