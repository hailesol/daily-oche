// The rules of the games played around one board. A game is its set-up plus the list of everything thrown, so undo is just replaying all but the last.
import { fewest, RINGS } from './rules.js';
export const IMPOSSIBLE = [163, 166, 169, 172, 173, 175, 176, 178, 179];
export const GAMES = {
  501: { name: '501', max: 6, min: 1, say: 'Race down to zero, finishing on a double.' },
  killer: { name: 'Killer', max: 8, min: 2, say: "Hit your double, then take everyone else's lives." },
  clock: { name: 'Around the Clock', max: 6, min: 1, say: 'Hit 1 to 20 in order, then the bull.' },
  ten: { name: 'Random ten', max: 6, min: 1, say: 'Ten fresh checkouts. Fewest darts wins.' },
};
export const BANDS = [[20, 40], [32, 60], [41, 80], [61, 90], [81, 100], [81, 110], [101, 120], [111, 130], [121, 150], [141, 170]]; // ten legs: each starts on a number from its band
export const tenNumbers = (r = Math.random) => { const out = []; for (const [a, b] of BANDS) { let n; do n = a + Math.floor(r() * (b - a + 1)); while (!fewest(n) || out.includes(n)); out.push(n); } return out; };
const need = n => fewest(n) ? ['r' + n] : [];

const begin = {
  501: s => ({ leg: 1, starter: 0, players: s.players.map(name => ({ name, left: s.start, legs: 0, darts: 0, scored: 0, legDarts: 0, high: 0, best: null, last: null })) }),
  killer: s => ({ players: s.players.map((name, i) => ({ name, number: s.numbers[i], lives: s.lives, killer: false, out: false, darts: 0 })) }),
  clock: s => ({ players: s.players.map(name => ({ name, at: 1, darts: 0, hits: 0 })) }),
  ten: s => ({ players: s.players.map(name => ({ name, left: s.targets[0], darts: 0, legDarts: 0, visits: 0, each: [], done: false, last: null })) }),
};
const next = g => { for (let i = 0; i < g.players.length; i++) { g.turn = (g.turn + 1) % g.players.length; if (!g.players[g.turn].out && !g.players[g.turn].done) break; } g.dart = 0; };
const tenOrder = (a, b) => { const sum = p => p.darts; if (sum(a) !== sum(b)) return sum(a) - sum(b); for (let i = 9; i >= 0; i--) if (a.each[i] !== b.each[i]) return a.each[i] - b.each[i]; return 0; }; // level on darts: whoever did the last leg quicker, then the one before
function tenOver(g) { const in_ = g.players.filter(p => !p.out); if (!in_.length || in_.some(p => !p.done)) return false; const l = [...in_].sort(tenOrder); g.winner = g.players.indexOf(l[0]); g.tied = l.filter(p => !tenOrder(p, l[0])).map(p => g.players.indexOf(p)); return true; }

const step = {
  501(g, e, s) { // {s: score, d: darts, out: true when it finished the leg}
    const p = g.players[g.turn], bust = !e.out && p.left - e.s < 2; p.darts += e.d; p.legDarts += e.d; p.last = bust ? 'Bust' : e.s;
    if (!bust) { p.left -= e.s; p.scored += e.s; p.high = Math.max(p.high, e.s); }
    if (!e.out) { next(g); g.calls = [bust ? 'bust' : String(e.s), ...need(g.players[g.turn].left)]; return; }
    p.legs++; p.best = Math.min(p.best ?? 999, p.legDarts);
    if (p.legs >= s.legs) { g.winner = g.turn; g.calls = ['match']; return; }
    g.calls = [g.leg <= 10 ? 'leg' + g.leg : 'shot']; g.leg++; g.starter = (g.starter + 1) % g.players.length; g.turn = g.starter; if (g.players[g.turn].out) next(g);
    for (const q of g.players) { q.left = s.start; q.legDarts = 0; q.last = null; }
  },
  killer(g, e) { // {p: whose double was hit, or -1 for a miss}
    const me = g.players[g.turn], hit = g.players[e.p]; me.darts++; g.dart++; g.calls = [];
    if (hit && !hit.out) {
      if (!me.killer) { if (hit === me) { me.killer = true; g.calls = ['killer']; } }
      else { hit.lives--; g.calls = [hit === me ? 'safe' : 'life']; if (!hit.lives) { hit.out = true; g.calls = ['out']; } }
    }
    const alive = g.players.filter(p => !p.out); if (alive.length === 1) { g.winner = g.players.indexOf(alive[0]); g.calls = ['match']; return; }
    if (g.dart === 3 || me.out) next(g);
  },
  clock(g, e) { // {m: 0 for a miss, 1 for a hit, 2 or 3 to jump on a double or treble}
    const p = g.players[g.turn]; p.darts++; g.dart++; g.calls = [];
    if (e.m) { p.hits++; if (p.at === 21) { p.at = 22; g.winner = g.turn; g.calls = ['match']; return; } p.at = Math.min(21, p.at + e.m); }
    if (g.dart === 3) { next(g); const a = g.players[g.turn].at; g.calls = [a === 21 ? 'tbull' : 't' + a]; }
  },
};
step.ten = (g, e, s) => { // like 501 over ten short legs. {by} says who threw when everyone plays at once on their own phones
  const i = e.by ?? g.turn, p = g.players[i], bust = !e.out && p.left - e.s < 2; if (p.done || p.out) return;
  p.darts += e.d; p.legDarts += e.d; p.visits++; p.last = bust ? 'Bust' : e.s; g.calls = [bust ? 'bust' : String(e.s)];
  if (!bust && !e.out) p.left -= e.s;
  if (e.out) { p.each.push(p.legDarts); p.legDarts = 0; g.calls = ['leg' + p.each.length]; if (p.each.length === 10) { p.done = true; p.left = 0; g.calls = ['shot']; } else p.left = s.targets[p.each.length]; }
  if (tenOver(g)) { g.calls = ['match']; return; }
  g.turn = i; next(g); const q = g.players[e.by ?? g.turn]; if (!q.done) g.calls.push(...need(q.left));
};
function gone(g, i) { // somebody left: the rest play on
  const p = g.players[i]; if (!p || p.out) return; p.out = p.gone = true; if (p.lives) p.lives = 0; g.calls = [];
  const in_ = g.players.filter(q => !q.out); if (g.kind === 'ten') { if (tenOver(g)) { g.calls = ['match']; return; } }
  else if (in_.length === 1) { g.winner = g.players.indexOf(in_[0]); g.calls = ['match']; return; }
  if (g.turn === i) next(g);
}
export function replay(setup, thrown) {
  const g = { kind: setup.kind, turn: 0, dart: 0, winner: null, tied: null, calls: ['on'], ...begin[setup.kind](setup) };
  for (const e of thrown) { if (g.winner !== null) break; if (e.gone !== undefined) gone(g, e.gone); else step[setup.kind](g, e, setup); }
  return g;
}
// Nearest the bull starts. Two in the bull, two in the 25, or dead level and they throw again: that gives -1.
export function nearest(marks) { const far = m => Math.hypot(...m), rank = m => far(m) <= RINGS[0] ? 0 : far(m) <= RINGS[1] ? 1 : 2, l = marks.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || far(a.m) - far(b.m)), [a, b] = l; return rank(a.m) === rank(b.m) && (rank(a.m) < 2 || Math.abs(far(a.m) - far(b.m)) < .5) ? -1 : a.i; }
export const numbers = (n, r = Math.random) => { const l = Array.from({ length: 20 }, (_, i) => i + 1), out = []; while (out.length < n) out.push(l.splice(Math.floor(r() * l.length), 1)[0]); return out; };
// Who threw each dart or visit, so an undo can go back past the computer's turns.
export function throwers(setup, thrown) { return thrown.map((e, i) => e.by ?? (e.gone !== undefined ? -1 : replay(setup, thrown.slice(0, i)).turn)); }
