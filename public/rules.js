// Dartboard geometry in millimetres from the bull, shared by the page and the server.
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
export const RINGS = [6.35, 15.9, 99, 107, 162, 170];
export const HALF = 212;      // the square photo covers this many mm each side of the bull
export const SLACK = 4;       // allowance, in mm, for a tap that is slightly off
export function bed(x, y) {   // y grows downwards, as on screen
  const r = Math.hypot(x, y), n = ORDER[Math.floor(((Math.atan2(x, -y) * 180 / Math.PI + 369) % 360) / 18)];
  if (r <= RINGS[0]) return ['Bull', 50];
  if (r <= RINGS[1]) return ['25', 25];
  if (r > RINGS[5]) return ['Miss', 0];
  if (r > RINGS[4]) return ['D' + n, 2 * n];
  if (r > RINGS[2] && r <= RINGS[3]) return ['T' + n, 3 * n];
  return [String(n), n];
}
// Could these one to three marks make this score, allowing for the slack?
export function fits(marks, score) {
  let sums = new Set([0]);
  for (const [x, y] of marks) {
    const v = new Set([bed(x, y)[1]]);
    for (let a = 0; a < 16; a++) v.add(bed(x + SLACK * Math.cos(a * Math.PI / 8), y + SLACK * Math.sin(a * Math.PI / 8))[1]);
    sums = new Set([...sums].flatMap(s => [...v].map(w => s + w)));
  }
  return sums.has(score);
}

/* ---------- checking out ---------- */
const DOUBLES = [20, 16, 18, 8, 12, 10, 4, 14, 6, 2, 1, 19, 17, 15, 13, 11, 9, 7, 5, 3]; // most players' favourites first
const LAST = [...DOUBLES.map((n, i) => ['D' + n, 2 * n, i * .15]), ['Bull', 50, 5]];
const LEAD = [...Array.from({ length: 20 }, (_, i) => ['S' + (i + 1), i + 1, 1]), ['25', 25, 3], ['Bull', 50, 8],
  ...Array.from({ length: 20 }, (_, i) => ['T' + (i + 1), 3 * (i + 1), 3 + (19 - i) * .25])];
const OUTS = {}, FEWEST = {}; // the friendliest finish from each number, and the fewest darts it can take
const offer = (n, route, cost) => { FEWEST[n] = Math.min(FEWEST[n] ?? 9, route.length); if (!(OUTS[n]?.cost <= cost)) OUTS[n] = { route, cost }; };
for (const [d, v, c] of LAST) {
  offer(v, [d], c);
  for (const [a, x, p] of LEAD) { offer(v + x, [a, d], c + p + 3);
    for (const [b, y, q] of LEAD) if (x >= y) offer(v + x + y, [a, b, d], c + p + q + 6); }
}
export const finish = n => OUTS[n]?.route ?? null;     // a suggested way out, or null when three darts can't do it
export const fewest = n => FEWEST[n] ?? 0;             // 0 when it can't be finished in one visit
export const isDouble = m => /^(D|Bull)/.test(bed(...m)[0]);
// Could these marks be a checkout: the right total, with a double among them?
export function fitsOut(marks, score) {
  let ways = new Map([['0/0', [0, 0]]]);
  for (const [x, y] of marks) {
    const v = new Map(), see = (a, b) => { const [name, n] = bed(a, b); v.set(name, [n, /^(D|Bull)/.test(name) ? 1 : 0]); };
    see(x, y); for (let a = 0; a < 16; a++) see(x + SLACK * Math.cos(a * Math.PI / 8), y + SLACK * Math.sin(a * Math.PI / 8));
    const next = new Map(); for (const [s, d] of ways.values()) for (const [n, e] of v.values()) next.set(s + n + '/' + (d | e), [s + n, d | e]);
    ways = next;
  }
  return ways.has(score + '/1');
}
