// 501 leagues and knockouts: who plays whom, when, and the results. Results come from the live match itself (see lobby.js), never from a player.
export const WIN = 5; // points for a win. A loss gets none
const MAX = { league: 20, cup: 32 };
export const COMP_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS comps (code TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, owner TEXT NOT NULL, start INTEGER NOT NULL, legs INTEGER NOT NULL, twice INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'open', winner TEXT, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS entrants (comp TEXT NOT NULL, player TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (comp, player))`,
  `CREATE INDEX IF NOT EXISTS entrants_player ON entrants (player)`,
  // how: empty until it's decided, then played, walkover, bye or void. asked, playat and agreed hold the invite: agreed is 1 for yes and -1 for no
  `CREATE TABLE IF NOT EXISTS fixtures (id TEXT PRIMARY KEY, comp TEXT NOT NULL, round INTEGER NOT NULL, slot INTEGER NOT NULL, a TEXT, b TEXT, winner TEXT, la INTEGER NOT NULL DEFAULT 0, lb INTEGER NOT NULL DEFAULT 0, how TEXT, played INTEGER, lobby TEXT, asked TEXT, askedat INTEGER, playat INTEGER, agreed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS fixtures_comp ON fixtures (comp, round, slot)`, `CREATE INDEX IF NOT EXISTS fixtures_a ON fixtures (a)`, `CREATE INDEX IF NOT EXISTS fixtures_b ON fixtures (b)`,
];
const shuffle = l => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const id = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---- the draw ---- */
export function leagueDraw(players, twice) { // everyone plays everyone, nobody twice in a round
  const l = shuffle(players); if (l.length % 2) l.push(null); const n = l.length, out = [];
  for (let r = 0; r < n - 1; r++) { let slot = 0; for (let i = 0; i < n / 2; i++) { const a = l[i], b = l[n - 1 - i]; if (a && b) out.push(r % 2 ? { round: r, slot: slot++, a: b, b: a } : { round: r, slot: slot++, a, b }); } l.splice(1, 0, l.pop()); }
  return twice ? [...out, ...out.map(f => ({ round: f.round + n - 1, slot: f.slot, a: f.b, b: f.a }))] : out;
}
export function cupDraw(players) { // a random draw. Spare places go through as byes in the first round only
  const l = shuffle(players); let size = 2; while (size < l.length) size *= 2; const m = size / 2, out = [], rounds = Math.log2(size), order = shuffle(Array.from({ length: m }, (_, i) => i));
  const first = Array.from({ length: m }, (_, i) => ({ round: 0, slot: i, a: l[i], b: null })); l.slice(m).forEach((p, i) => first[order[i]].b = p);
  for (const f of first) out.push(f.b ? f : { ...f, winner: f.a, how: 'bye' });
  for (let r = 1; r < rounds; r++) for (let s = 0; s < size / 2 ** (r + 1); s++) { const up = side => { const w = out.find(f => f.round === r - 1 && f.slot === 2 * s + side); return w?.winner ?? null; }; out.push({ round: r, slot: s, a: up(0), b: up(1) }); }
  return out;
}
export function table(players, fixtures) {
  const t = new Map(players.map(p => [p, { id: p, p: 0, w: 0, l: 0, f: 0, a: 0, pts: 0 }]));
  for (const f of fixtures) { if (!f.how || f.how === 'void' || f.how === 'bye') continue; const A = t.get(f.a), B = t.get(f.b); if (!A || !B) continue;
    A.p++; B.p++; A.f += f.la; A.a += f.lb; B.f += f.lb; B.a += f.la; const [w, l] = f.winner === f.a ? [A, B] : [B, A]; w.w++; w.pts += WIN; l.l++; }
  const met = (x, y) => fixtures.filter(f => f.how && (f.a === x.id && f.b === y.id || f.a === y.id && f.b === x.id)).reduce((n, f) => n + (f.winner === y.id ? 1 : -1), 0);
  return [...t.values()].sort((x, y) => y.pts - x.pts || (y.f - y.a) - (x.f - x.a) || y.f - x.f || met(x, y));
}

/* ---- results ---- */
export async function settle(env, fix, winner, la, lb, how) { // once only: a second report changes nothing
  const now = Date.now(), r = await env.DB.prepare('UPDATE fixtures SET winner = ?2, la = ?3, lb = ?4, how = ?5, played = ?6, lobby = NULL WHERE id = ?1 AND how IS NULL AND (a = ?2 OR b = ?2 OR ?2 IS NULL)').bind(fix, winner, la, lb, how, now).run();
  if (!r.meta.changes) return false; await carryOn(env, (await env.DB.prepare('SELECT comp FROM fixtures WHERE id = ?').bind(fix).first()).comp); return true;
}
async function carryOn(env, code) { // sends winners through, gives wins against anyone who has left, and finishes things off
  const C = await env.DB.prepare('SELECT * FROM comps WHERE code = ?').bind(code).first(); if (C?.state !== 'on') return;
  const gone = new Set((await env.DB.prepare('SELECT player FROM entrants WHERE comp = ? AND gone = 1').bind(code).all()).results.map(x => x.player));
  for (let pass = 0; pass < 12; pass++) {
    const F = (await env.DB.prepare('SELECT * FROM fixtures WHERE comp = ? ORDER BY round, slot').bind(code).all()).results, todo = [];
    if (C.kind === 'cup') for (const f of F) if (f.how) { const n = F.find(x => x.round === f.round + 1 && x.slot === f.slot >> 1), side = f.slot % 2 ? 'b' : 'a'; if (n && !n.how && n[side] !== f.winner) todo.push(env.DB.prepare(`UPDATE fixtures SET ${side} = ? WHERE id = ? AND how IS NULL`).bind(f.winner, n.id)); }
    for (const f of F) if (!f.how && f.a && f.b && (gone.has(f.a) || gone.has(f.b))) { const both = gone.has(f.a) && gone.has(f.b), w = both ? C.kind === 'cup' ? f.a : null : gone.has(f.a) ? f.b : f.a;
      todo.push(env.DB.prepare('UPDATE fixtures SET winner = ?2, la = ?3, lb = ?4, how = ?5, played = ?6 WHERE id = ?1 AND how IS NULL').bind(f.id, w, !both && w === f.a ? C.legs : 0, !both && w === f.b ? C.legs : 0, both ? 'void' : 'walkover', Date.now())); }
    if (todo.length) { await env.DB.batch(todo); continue; }
    if (F.length && F.every(f => f.how)) { const ids = [...new Set(F.flatMap(f => [f.a, f.b]).filter(Boolean))], w = C.kind === 'cup' ? F.at(-1).winner : table(ids.filter(x => !gone.has(x)).length ? ids.filter(x => !gone.has(x)) : ids, F.map(f => f))[0]?.id;
      const top = C.kind === 'cup' ? w : table(ids, F).find(x => !gone.has(x.id))?.id ?? w; await env.DB.prepare("UPDATE comps SET state = 'done', winner = ? WHERE code = ? AND state = 'on'").bind(top, code).run(); }
    return;
  }
}
export async function quit(env, player, code) { // one competition, or all of them when an account is deleted
  const mine = (await env.DB.prepare('SELECT c.code, c.state, c.owner FROM entrants e JOIN comps c ON c.code = e.comp WHERE e.player = ?1 AND (?2 IS NULL OR c.code = ?2)').bind(player, code ?? null).all()).results;
  for (const c of mine) {
    if (c.state === 'open') await env.DB.prepare('DELETE FROM entrants WHERE comp = ? AND player = ?').bind(c.code, player).run();
    else { await env.DB.prepare('UPDATE entrants SET gone = 1 WHERE comp = ? AND player = ?').bind(c.code, player).run(); await carryOn(env, c.code); }
    if (c.owner === player) await env.DB.prepare('UPDATE comps SET owner = COALESCE((SELECT player FROM entrants WHERE comp = ?1 AND gone = 0 AND player != ?2 LIMIT 1), owner) WHERE code = ?1').bind(c.code, player).run();
    if (!(await env.DB.prepare('SELECT 1 FROM entrants WHERE comp = ? AND gone = 0').bind(c.code).first())) await wipe(env, c.code);
  }
}
const wipe = (env, code) => env.DB.batch(['DELETE FROM fixtures WHERE comp = ?', 'DELETE FROM entrants WHERE comp = ?', 'DELETE FROM comps WHERE code = ?'].map(s => env.DB.prepare(s).bind(code)));

// The room for a match has emptied: forget it, and any invite to play there and then
export const roomGone = (env, fix) => env.DB.prepare('UPDATE fixtures SET lobby = NULL, asked = CASE WHEN playat IS NULL THEN NULL ELSE asked END WHERE id = ? AND how IS NULL').bind(fix).run();

/* ---- routes, all under /api/comp ---- */
const NOW_LASTS = 6 * 3600_000; // an invite to play straight away goes stale after this
const face = (f, me, now) => { // the invite as one player sees it
  if (!f.asked || f.how || f.playat === null && now - f.askedat > NOW_LASTS || f.playat && now - f.playat > 864e5) return { ask: null };
  return { ask: { mine: f.asked === me, at: f.playat, since: f.askedat, agreed: f.agreed } };
};
const LIST = `SELECT f.*, c.name AS comp_name, c.kind, c.start, c.legs, c.twice, c.verify, pa.name AS an, pb.name AS bn, (SELECT MAX(round) FROM fixtures x WHERE x.comp = f.comp) AS last FROM fixtures f JOIN comps c ON c.code = f.comp LEFT JOIN players pa ON pa.id = f.a LEFT JOIN players pb ON pb.id = f.b`;
const show = (f, me, now) => ({ id: f.id, round: f.round, last: f.last, slot: f.slot, a: f.a, b: f.b, an: f.a ? f.an ?? 'Left' : null, bn: f.b ? f.bn ?? 'Left' : null, winner: f.winner, la: f.la, lb: f.lb, how: f.how, comp: f.comp, compName: f.comp_name, kind: f.kind, ...(f.a === me || f.b === me ? { me: true, vs: f.a === me ? f.bn : f.an, waiting: !!f.lobby, ...face(f, me, now) } : {}) });

export async function compRoute(route, { env, p, pro, body, url, now, spell, clean, rude, Fail, guard, lobby }) {
  const code = String(body.code ?? url.searchParams.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''), get = c => env.DB.prepare('SELECT * FROM comps WHERE code = ?').bind(c).first();
  const mineOnly = async () => { const C = await get(code); if (!C) throw new Fail(404, 'That competition has gone.'); if (C.owner !== p.id) throw new Fail(403, 'Only the organiser can do that.'); return C; };
  const fixture = async (either = false) => { const f = await env.DB.prepare(`${LIST} WHERE f.id = ?`).bind(String(body.fixture ?? '')).first(); if (!f) throw new Fail(404, 'That match has gone.'); if (!either && f.a !== p.id && f.b !== p.id) throw new Fail(403, "That isn't your match."); if (f.how) throw new Fail(409, 'That match has been decided.'); if (!f.a || !f.b) throw new Fail(409, "You don't know who you're playing yet."); return f; };
  switch (route) {
    case 'GET comps': {
      const C = (await env.DB.prepare(`SELECT c.code, c.name, c.kind, c.state, c.start, c.legs, c.owner = ?1 AS own, c.winner = ?1 AS won, (SELECT name FROM players WHERE id = c.winner) AS champ, (SELECT COUNT(*) FROM entrants x WHERE x.comp = c.code) AS players, (SELECT COUNT(*) FROM fixtures f WHERE f.comp = c.code AND f.how IS NULL AND (f.a = ?1 OR f.b = ?1) AND f.a IS NOT NULL AND f.b IS NOT NULL) AS todo FROM entrants e JOIN comps c ON c.code = e.comp WHERE e.player = ?1 AND e.gone = 0 ORDER BY c.state = 'done', c.created DESC LIMIT 60`).bind(p.id).all()).results;
      const F = (await env.DB.prepare(`${LIST} WHERE (f.a = ?1 OR f.b = ?1) AND f.how IS NULL AND f.asked IS NOT NULL AND c.state = 'on'`).bind(p.id).all()).results.map(f => show(f, p.id, now)).filter(f => f.ask && !(f.ask.agreed === -1 && !f.ask.mine));
      return { comps: C, matches: F.sort((x, y) => (x.ask.at ?? 0) - (y.ask.at ?? 0)) };
    }
    case 'GET comp': {
      const C = await get(code); if (!C || !(await env.DB.prepare('SELECT 1 FROM entrants WHERE comp = ? AND player = ?').bind(code, p.id).first())) throw new Fail(404, "You're not in that competition, or it has gone.");
      const E = (await env.DB.prepare('SELECT e.player AS id, e.gone, p.name FROM entrants e LEFT JOIN players p ON p.id = e.player WHERE e.comp = ? ORDER BY p.name').bind(code).all()).results.map(e => ({ ...e, name: e.name ?? 'Left' })), F = (await env.DB.prepare(`${LIST} WHERE f.comp = ? ORDER BY f.round, f.slot`).bind(code).all()).results, name = new Map(E.map(e => [e.id, e.name]));
      return { code, name: C.name, kind: C.kind, start: C.start, legs: C.legs, twice: !!C.twice, verify: !!C.verify, state: C.state, own: C.owner === p.id, me: p.id, champ: C.winner ? name.get(C.winner) ?? 'Left' : null, won: C.winner === p.id, players: E,
        fixtures: F.map(f => show(f, p.id, now)), table: C.kind === 'league' && C.state !== 'open' ? table(E.map(e => e.id), F).map(r => ({ ...r, name: name.get(r.id), gone: !!E.find(e => e.id === r.id)?.gone })) : null };
    }
    case 'POST comp/new': {
      pro(); const kind = body.kind === 'cup' ? 'cup' : 'league', name = clean(body.name, 24), start = [301, 501, 701].includes(body.start) ? body.start : 501, legs = [1, 2, 3, 4, 5].includes(body.legs) ? body.legs : 2;
      if (name.length < 2) throw new Fail(400, 'Give it a name of 2 to 24 characters.'); if (rude.hasMatch(name)) throw new Fail(400, 'Pick a cleaner name.');
      if ((await env.DB.prepare("SELECT COUNT(*) n FROM comps WHERE owner = ? AND state != 'done'").bind(p.id).first()).n >= 20) throw new Fail(400, 'You have 20 under way. Finish or delete one first.');
      const c = spell(7); await env.DB.batch([env.DB.prepare('INSERT INTO comps (code, kind, name, owner, start, legs, twice, created, verify) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(c, kind, name, p.id, start, legs, kind === 'league' && body.twice === true ? 1 : 0, now, body.verify === true ? 1 : 0), env.DB.prepare('INSERT INTO entrants (comp, player) VALUES (?, ?)').bind(c, p.id)]); return { code: c };
    }
    case 'POST comp/join': {
      pro(); const missed = await guard(), C = await get(code); if (!C) { await missed(); throw new Fail(404, 'No league or knockout has that code.'); }
      if (await env.DB.prepare('SELECT 1 FROM entrants WHERE comp = ? AND player = ?').bind(code, p.id).first()) return { code }; if (C.state !== 'open') throw new Fail(409, 'That one has already started.');
      const r = await env.DB.prepare('INSERT OR IGNORE INTO entrants (comp, player) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM entrants WHERE comp = ?1) < ?3').bind(code, p.id, MAX[C.kind]).run(); if (!r.meta.changes) throw new Fail(400, 'That one is full.'); return { code };
    }
    case 'POST comp/start': { // closes entries and makes the draw
      const C = await mineOnly(), P = (await env.DB.prepare('SELECT player FROM entrants WHERE comp = ?').bind(code).all()).results.map(x => x.player); if (C.state !== 'open') throw new Fail(409, "It's already under way."); if (P.length < 2) throw new Fail(400, 'You need at least two players.');
      if (!(await env.DB.prepare("UPDATE comps SET state = 'on' WHERE code = ? AND state = 'open'").bind(code).run()).meta.changes) throw new Fail(409, "It's already under way.");
      const F = C.kind === 'cup' ? cupDraw(P) : leagueDraw(P, C.twice); for (let i = 0; i < F.length; i += 50) await env.DB.batch(F.slice(i, i + 50).map(f => env.DB.prepare('INSERT INTO fixtures (id, comp, round, slot, a, b, winner, how) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id(), code, f.round, f.slot, f.a, f.b, f.winner ?? null, f.how ?? null)));
      await carryOn(env, code); return { code };
    }
    case 'POST comp/leave': await quit(env, p.id, code); return { ok: true };
    case 'POST comp/remove': { await mineOnly(); if (body.id === p.id) throw new Fail(400, 'Use Leave for that.'); await quit(env, String(body.id ?? ''), code); return { code }; }
    case 'POST comp/delete': await mineOnly(); await wipe(env, code); return { ok: true };
    case 'POST comp/award': { const f = await fixture(true), C = await get(f.comp); if (C.owner !== p.id) throw new Fail(403, 'Only the organiser can do that.'); if (body.id !== f.a && body.id !== f.b) throw new Fail(400, 'Pick one of the two players.'); await settle(env, f.id, body.id, body.id === f.a ? C.legs : 0, body.id === f.b ? C.legs : 0, 'walkover'); return { code: f.comp }; }
    case 'POST comp/ask': { const f = await fixture(), at = body.at ?? null; if (at !== null && (!Number.isInteger(at) || at < now - 3e5 || at > now + 90 * 864e5)) throw new Fail(400, 'Pick a time in the next three months.'); await env.DB.prepare('UPDATE fixtures SET asked = ?, askedat = ?, playat = ?, agreed = 0 WHERE id = ? AND how IS NULL').bind(p.id, now, at, f.id).run(); return { code: f.comp }; }
    case 'POST comp/answer': { const f = await fixture(); if (!f.asked || f.asked === p.id) throw new Fail(409, "There's no invite to answer."); await env.DB.prepare('UPDATE fixtures SET agreed = ? WHERE id = ? AND asked = ? AND how IS NULL').bind(body.yes === true ? 1 : -1, f.id, f.asked).run(); return { code: f.comp }; }
    case 'POST comp/play': { // into the room for this match, opening it if nobody has yet
      pro(); const f = await fixture(), me = { id: p.id, name: p.name, pro: true }; let got = f.lobby ? await lobby(f.lobby).enter(me) : null, c = f.lobby;
      for (let i = 0; !got && i < 5; i++) { c = spell(6); got = await lobby(c).open(c, me, { id: f.id, comp: f.comp, title: f.comp_name, kind: f.kind, a: f.a, b: f.b, start: f.start, first: f.legs, verify: !!f.verify, other: f.a === p.id ? f.bn : f.an }); }
      if (!got?.ticket) throw new Fail(503, 'Try again in a moment.');
      await env.DB.prepare('UPDATE fixtures SET lobby = ?1, agreed = CASE WHEN asked IS NOT NULL AND asked != ?2 THEN 1 ELSE agreed END, askedat = CASE WHEN asked IS NULL OR playat IS NULL THEN ?3 ELSE askedat END, asked = COALESCE(asked, ?2) WHERE id = ?4 AND how IS NULL').bind(c, p.id, now, f.id).run(); return { code: c, ...got };
    }
  }
  throw new Fail(404, 'Not found.');
}
