// Computer players. They throw at a real board: pick a target, miss it by a little or a lot, and take whatever that lands in.
import { bed, finish, fewest, ORDER } from './rules.js';
export const TOP = 10, USUAL = 5; // ten levels. Each step up misses by less: about 40 mm each way at level 1, 7.5 mm at level 10
const missBy = level => 40 * (7.5 / 40) ** ((Math.min(TOP, Math.max(1, level)) - 1) / (TOP - 1));
const NAMES = ['The Rookie', 'Pub Player', 'League Player', 'County Player', 'The Pro'];
export const botName = level => NAMES[Math.min(4, Math.max(0, Math.ceil(level / 2) - 1))];
export const average = level => [17, 23, 28, 33, 42, 51, 60, 70, 82, 91][level - 1]; // points a visit at 501, measured over hundreds of legs
const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
function spot(t) { // the middle of a target, in mm from the bull
  if (t === 'Bull' || t === '25') return [0, 0];
  const a = ORDER.indexOf(+t.slice(1)) * Math.PI / 10, d = { S: 134, T: 103, D: 166 }[t[0]]; return [d * Math.sin(a), -d * Math.cos(a)];
}
export function dart(target, level, r = Math.random) { const [x, y] = spot(target), m = missBy(level); return bed(x + normal(r) * m, y + normal(r) * m); }
function aim(left, darts) { // what to throw at with this much left and this many darts in hand
  const way = finish(left); if (way && way.length <= darts) return way[0];
  if (left > 62) return left - 60 >= 2 ? 'T20' : 'S20';
  if (left <= 40 && left % 2 === 0) return 'D' + left / 2; if (left === 50) return 'Bull';
  for (const good of [32, 40, 16, 36, 24, 20, 8, 12, 4, 2]) if (left - good >= 1 && left - good <= 20) return 'S' + (left - good);
  return 'S20';
}
export function visit(left, level, r = Math.random) { // one turn at 501 or a checkout
  let now = left; const m = [];
  for (let i = 1; i <= 3; i++) {
    const [name, v] = dart(aim(now, 4 - i), level, r); m.push(name); now -= v;
    if (now === 0 && /^(D|Bull)/.test(name) && fewest(left) && fewest(left) <= i) return { s: left, d: i, out: true, m };
    if (now < 2) return { s: left - now, d: 3, m };
  }
  return { s: left - now, d: 3, m };
}
export const bullThrow = (level, r = Math.random) => [0, 0].map(() => Math.round(normal(r) * missBy(level) * 10) / 10); // one dart at the bull, to see who starts
export function botMove(g, set, i, level, r = Math.random) {
  const p = g.players[i];
  if (g.kind === '501' || g.kind === 'ten') return visit(p.left, level, r);
  if (g.kind === 'killer') {
    const others = g.players.filter(q => q !== p && !q.out), most = Math.max(...others.map(q => q.lives)), pick = others.filter(q => q.lives === most), t = p.killer ? pick[Math.floor(r() * pick.length)] : p, [hit] = dart('D' + t.number, level, r);
    const k = g.players.findIndex(q => 'D' + q.number === hit && !q.out); return { p: p.killer || g.players[k] === p ? k : -1, m: [hit] };
  }
  if (p.at === 21) { const [hit] = dart('Bull', level, r), ok = hit === '25' || hit === 'Bull'; return { m: ok ? 1 : 0, hit }; }
  const [hit] = dart((set.jump && level > 6 ? 'T' : 'S') + p.at, level, r), on = hit.replace(/^[DT]/, '') === String(p.at); return { m: on ? set.jump ? { D: 2, T: 3 }[hit[0]] || 1 : 1 : 0, hit };
}
