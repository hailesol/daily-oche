// The Oche: every rule that matters is enforced here, never in the page.
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';
import { fewest, fitsOut, HALF } from '../public/rules.js';
import { BANDS } from '../public/games.js';
import { fromApple } from './apple.js';
import { COMP_SCHEMA, compRoute, quit } from './comps.js';
export { Lobby } from './lobby.js';
export { Link } from './link.js';

const FIX = 20_000;          // how long the latest score can be undone
const GRACE = 2 * 3600_000;  // finish a game that was under way at midnight
const ZONE = 'Europe/London';
const ACCOUNTS_PER_DAY = 20;  // new players per connection per day
const PAIR_FOR = 10 * 60_000, CAMERA_FOR = 12 * 3600_000; // a camera code lasts ten minutes, a linked camera twelve hours
const CAMERA_MAY = ['GET state', 'POST visit', 'POST undo'];
const MAX_LEAGUES = 10, MAX_MEMBERS = 100;
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
const N = BANDS.length;
const FIRST = '2026-01-01';  // past challenges go back to here; the ones before launch fill the calendar
const FREE = 3;              // past challenges a day without Pro
const BUNDLE = 'com.hailesol.dailyoche', PRO = BUNDLE + '.pro';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, fold TEXT UNIQUE NOT NULL, banned INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS plays (player TEXT NOT NULL, date TEXT NOT NULL, v TEXT NOT NULL DEFAULT '[]', cleared INTEGER NOT NULL DEFAULT 0, darts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, prev INTEGER NOT NULL DEFAULT 0, fix INTEGER NOT NULL DEFAULT 0, photos INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player, date))`,
  `DROP TABLE IF EXISTS photos`, // earlier versions kept pictures; now only where the darts landed is kept
  `CREATE TABLE IF NOT EXISTS checks (player TEXT NOT NULL, date TEXT NOT NULL, round INTEGER NOT NULL, marks TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player, date, round))`,
  // plays and checks hold results from the first version of the game, which had different rules
  `CREATE TABLE IF NOT EXISTS games (player TEXT NOT NULL, date TEXT NOT NULL, v TEXT NOT NULL DEFAULT '[]', cleared INTEGER NOT NULL DEFAULT 0, darts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, prev INTEGER NOT NULL DEFAULT 0, fix INTEGER NOT NULL DEFAULT 0, photos INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player, date))`,
  `CREATE TABLE IF NOT EXISTS outs (player TEXT NOT NULL, date TEXT NOT NULL, leg INTEGER NOT NULL, marks TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player, date, leg))`,
  `CREATE TABLE IF NOT EXISTS passes (txn TEXT PRIMARY KEY, player TEXT NOT NULL, kind TEXT NOT NULL, refunded INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)`, // who has Pro, one row per purchase
  `CREATE INDEX IF NOT EXISTS passes_player ON passes (player)`,
  `CREATE TABLE IF NOT EXISTS online (player TEXT NOT NULL, date TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (player, date))`, // legs played in lobbies each day, for the free limit
  `CREATE TABLE IF NOT EXISTS reports (player TEXT NOT NULL, about TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player, about))`,
  `CREATE INDEX IF NOT EXISTS games_board ON games (date, cleared DESC, darts)`,
  `CREATE TABLE IF NOT EXISTS leagues (code TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members (league TEXT NOT NULL, player TEXT NOT NULL, PRIMARY KEY (league, player))`,
  `CREATE INDEX IF NOT EXISTS members_player ON members (player)`,
  `CREATE TABLE IF NOT EXISTS pairs (code TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS cameras (token TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tries (who TEXT PRIMARY KEY, slot INTEGER NOT NULL, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS signups (who TEXT PRIMARY KEY, date TEXT NOT NULL, n INTEGER NOT NULL)`,
  ...COMP_SCHEMA,
];

/* ---------- small helpers ---------- */
class Fail extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const dateAt = ms => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const utc = d => Date.parse(d + 'T00:00:00Z');
const addDays = (d, n) => new Date(utc(d) + n * 864e5).toISOString().slice(0, 10);
function sinceMidnight(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, +x.value]));
  return (p.hour * 3600 + p.minute * 60 + p.second) * 1000;
}
const clean = (s, max) => String(s ?? '').normalize('NFKC').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);

let boot; // one-off set-up per server instance: tables, a secret seed and the launch date
function setup(env) {
  return boot ??= (async () => {
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
    const have = new Set((await env.DB.prepare("SELECT name FROM pragma_table_info('players')").all()).results.map(r => r.name)); // passwords came later
    for (const c of ['pass', 'salt', 'recover']) if (!have.has(c)) await env.DB.prepare(`ALTER TABLE players ADD COLUMN ${c} TEXT`).run().catch(e => { if (!/duplicate/i.test(String(e))) throw e; });
    // began: for a past challenge, the day it was played. Empty for a game played on its own day, and only those count on leaderboards and in stats.
    if (!(await env.DB.prepare("SELECT 1 FROM pragma_table_info('games') WHERE name = 'began'").first())) await env.DB.prepare('ALTER TABLE games ADD COLUMN began TEXT').run().catch(e => { if (!/duplicate/i.test(String(e))) throw e; });
    if (!(await env.DB.prepare("SELECT 1 FROM pragma_table_info('comps') WHERE name = 'verify'").first())) await env.DB.prepare('ALTER TABLE comps ADD COLUMN verify INTEGER NOT NULL DEFAULT 0').run().catch(e => { if (!/duplicate/i.test(String(e))) throw e; }); // must checkouts be checked by camera?
    await env.DB.batch([['seed', random(32)], ['launch', dateAt(Date.now())]].map(([k, v]) => env.DB.prepare('INSERT OR IGNORE INTO meta VALUES (?, ?)').bind(k, v)));
    return Object.fromEntries((await env.DB.prepare('SELECT k, v FROM meta').all()).results.map(r => [r.k, r.v]));
  })().catch(e => { boot = undefined; throw e; });
}

/* ---------- the day's ten starting numbers: the secret seed means nobody can work out tomorrow's ---------- */
const dice = async text => { let h = parseInt((await sha(text)).slice(0, 8), 16);
  return () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
export async function daily(seed, date) {
  const r = await dice(seed + ':legs:' + date), out = [];
  for (const [a, b] of BANDS) { let n; do n = a + Math.floor(r() * (b - a + 1)); while (!fewest(n) || out.includes(n)); out.push(n); }
  return out;
}

/* ---------- computer players: always labelled, never given a place, never counted as players ---------- */
const BOTS = [['The Machine', 88, .8], ['Treble Trouble', 76, .62], ['Steady Eddie Bot', 66, .5], ['Robo Oche', 60, .42], ['Bullseye Bot', 54, .36], ['Shanghai Sam 3000', 49, .31], ['Checkout Chip', 45, .3], ['The Pub Regular', 41, .23], ['Wire Finder', 36, .18], ['Bounce-Out Bot', 31, .14]]; // usual visit, chance of an easy double in a visit
const BOTS_UNTIL = 30; // they step aside once this many real people have played that day
async function bots(seed, date) {
  const r = await dice(seed + ':bots2:' + date), T = await daily(seed, date);
  return BOTS.map(([name, usual, skill]) => {
    let darts = 0;
    for (let left of T) for (let v = 1; ; v++) {
      const least = fewest(left), p = least && skill * (left <= 40 ? 1 : left <= 80 ? .6 : left <= 120 ? .32 : .12);
      if (p && r() < p || v >= 20) { darts += Math.max(least, 1 + Math.floor(r() * 3)); break; }
      darts += 3; const s = Math.round(usual * (.5 + r())); if (left - s >= 32) left -= s; else if (left > 40) left = [40, 36, 32, 24, 16][Math.floor(r() * 5)];
    }
    return { bot: true, name, cleared: N, darts };
  });
}

/* ---------- who is asking ---------- */
const COOKIE = '__Host-oche', STAY = 365 * 864e5;
const cookieOf = req => new RegExp('(?:^|; )' + COOKIE + '=([0-9a-f]{48})').exec(req.headers.get('cookie') || '')?.[1];
const cookie = (t, ms) => `${COOKIE}=${t}; Path=/; Max-Age=${ms / 1000}; HttpOnly; Secure; SameSite=Lax`; // the page's own scripts can't read it, and browsers keep it
const FIELDS = 'p.id, p.name, p.banned, p.pass IS NOT NULL AS secure, EXISTS (SELECT 1 FROM passes x WHERE x.player = p.id AND x.refunded = 0) AS pro';
async function who(req, env, need = true) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer /, ''), c = cookieOf(req);
  let p = null;
  if (t) {
    const h = await sha(t);
    p = await env.DB.prepare(`SELECT ${FIELDS}, 1 AS old FROM players p WHERE p.token = ?`).bind(h).first(); // signed up before there were passwords
    if (!p) { // a linked camera can score for its player and nothing else
      p = await env.DB.prepare(`SELECT ${FIELDS} FROM cameras c JOIN players p ON p.id = c.player WHERE c.token = ? AND c.expires > ?`).bind(h, Date.now()).first();
      if (p && !CAMERA_MAY.includes(req.method + ' ' + new URL(req.url).pathname.slice(5))) throw new Fail(403, 'Do that on your own device.');
    }
  }
  if (!p && c) p = await env.DB.prepare(`SELECT ${FIELDS} FROM sessions s JOIN players p ON p.id = s.player WHERE s.token = ? AND s.expires > ?`).bind(await sha(c), Date.now()).first();
  if (!p && need) throw new Fail(401, 'Log in to play.');
  return p;
}
async function member(req, env) { const p = await who(req, env); if (!p.pro) throw needPro('Private leagues come with Pro.'); return p; }
async function signIn(env, id, now) {
  const t = random(24);
  await env.DB.batch([env.DB.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await sha(t), id, now + STAY), env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now)]);
  return cookie(t, STAY);
}
/* Passwords never reach the server: the page stretches them into a long key first, and only a salted hash of that is kept. */
const locked = (salt, key) => sha('oche-pass:' + salt + ':' + key);
const keyOf = v => { if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) throw new Fail(400, 'Refresh the page and try again.'); return v; };
const saltOf = v => { if (typeof v !== 'string' || !/^[0-9a-f]{32}$/.test(v)) throw new Fail(400, 'Refresh the page and try again.'); return v; };
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const spell = n => { let s = ''; while (s.length < n) for (const x of crypto.getRandomValues(new Uint8Array(n))) if (x < 248 && s.length < n) s += ABC[x % 31]; return s; };
const tidy = v => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const address = async (req, meta, now) => sha(meta.seed + dateAt(now) + (req.headers.get('cf-connecting-ip') || 'local')); // the address itself is never stored
async function guard(env, meta, req, name, now) { // slows down anyone guessing passwords or codes
  const from = await address(req, meta, now), slot = Math.floor(now / 9e5), keys = [[from + ':' + name + ':' + slot, 10], [from + ':' + slot, 40]];
  for (const [k, max] of keys) if ((await env.DB.prepare('SELECT n FROM tries WHERE who = ?').bind(k).first())?.n >= max) throw new Fail(429, 'Too many tries. Wait 15 minutes and try again.');
  return () => env.DB.batch([...keys.map(([k]) => env.DB.prepare('INSERT INTO tries VALUES (?, ?, 1) ON CONFLICT (who) DO UPDATE SET n = n + 1').bind(k, slot)), env.DB.prepare('DELETE FROM tries WHERE slot < ?').bind(slot - 1)]);
}
const rude = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
function nameOf(body) {
  const name = clean(body.name, 18);
  if (name.length < 2) throw new Fail(400, 'Use a name of 2 to 18 characters.');
  if (rude.hasMatch(name)) throw new Fail(400, 'Pick a cleaner name. Everyone can see it.');
  return name;
}
const taken = e => { if (/UNIQUE/i.test(String(e))) throw new Fail(409, 'That name is taken. Try another.'); throw e; };

/* ---------- a player's game ---------- */
// A visit is [score, darts, 1 if it checked out]. Going past zero, leaving 1, or reaching zero without a double is a bust: the darts count, the score doesn't.
const tally = (visits, T) => {
  const legs = [{ start: T[0], left: T[0], darts: 0, scores: [] }];
  for (const [s, d, out] of visits) {
    const l = legs.at(-1), bust = !out && l.left - s < 2; l.darts += d; l.scores.push({ s, bust });
    if (out) { l.left = 0; if (legs.length < N) legs.push({ start: T[legs.length], left: T[legs.length], darts: 0, scores: [] }); else legs.done = true; }
    else if (!bust) l.left -= s;
  }
  const done = !!legs.done, cleared = done ? N : legs.length - 1, sum = l => l.reduce((a, x) => a + x.darts, 0);
  return { legs: [...legs], cleared, done, darts: sum(legs.slice(0, cleared)), thrown: sum(legs) };
};
function openDate(asked, now, past) { // today, yesterday for a short while after midnight, or any past challenge when asked for as one
  const t = dateAt(now);
  if (past) {
    if (typeof asked !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(asked) || Number.isNaN(utc(asked)) || addDays(asked, 0) !== asked || asked < FIRST || asked >= t) throw new Fail(404, "There's no past challenge for that day.");
    return { date: asked, late: false };
  }
  if (!asked || asked === t) return { date: t, late: false };
  if (asked === addDays(t, -1) && sinceMidnight(now) < GRACE) return { date: asked, late: true };
  throw new Fail(410, 'That day has closed.');
}
function boardDate(asked, now, first) { // leaderboards stay open to look back at, as far as the first day scores counted
  const t = dateAt(now); if (!asked) return t;
  if (!/^\d{4}-\d\d-\d\d$/.test(asked) || Number.isNaN(utc(asked)) || addDays(asked, 0) !== asked || asked < first || asked > t) throw new Fail(400, "There's no leaderboard for that day.");
  return asked;
}
const needPro = text => new Fail(402, text);
const usedFree = async (env, id, now) => (await env.DB.prepare('SELECT COUNT(*) n FROM games WHERE player = ? AND began = ?').bind(id, dateAt(now)).first()).n;
const getPlay = (env, id, date) => env.DB.prepare('SELECT * FROM games WHERE player = ? AND date = ?').bind(id, date).first();

const dayNo = (meta, date) => Math.max(0, Math.round((utc(date) - utc(meta.launch)) / 864e5) + 1); // 0 for days before launch
async function state(env, meta, p, now, asked, past = false) {
  let { date, late } = openDate(asked, now, past), row = await getPlay(env, p.id, date);
  const free = p.pro ? null : Math.max(0, FREE - await usedFree(env, p.id, now));
  if (past && free === 0 && !row?.done && !row?.began) throw needPro("That's your three free past challenges for today. Three more tomorrow, or go Pro for as many as you like.");
  if (late && (!row || row.done)) { date = dateAt(now); row = await getPlay(env, p.id, date); }
  const T = await daily(meta.seed, date), visits = row ? JSON.parse(row.v) : [], t = tally(visits, T);
  const days = (await env.DB.prepare('SELECT date, darts FROM games WHERE player = ? AND done = 1 AND began IS NULL ORDER BY date DESC').bind(p.id).all()).results;
  const photos = row?.photos ? (await env.DB.prepare('SELECT leg FROM outs WHERE player = ? AND date = ?').bind(p.id, date).all()).results.map(x => x.leg) : [];
  const has = new Set(days.map(x => x.date)); let d = dateAt(now), streak = 0;
  if (!has.has(d)) d = addDays(d, -1);
  while (has.has(d)) { streak++; d = addDays(d, -1); }
  let would; // where a past challenge would have finished on its day
  if (past && t.done && date >= meta.launch) {
    const m = await env.DB.prepare('SELECT COUNT(*) n, SUM(y.cleared = ?3 AND y.darts < ?2) b FROM games y JOIN players p ON p.id = y.player WHERE y.date = ?1 AND y.cleared > 0 AND y.began IS NULL AND p.banned = 0 AND y.player != ?4').bind(date, t.darts, N, p.id).first();
    if (m.n) would = { rank: (m.b || 0) + 1, of: m.n + 1, live: !!row && !row.began };
  }
  return {
    name: p.name, secure: !!p.secure, pro: !!p.pro, free, online: p.pro ? null : Math.max(0, 3 - ((await env.DB.prepare('SELECT n FROM online WHERE player = ? AND date = ?').bind(p.id, dateAt(now)).first())?.n ?? 0)), past, would, today: dateAt(now), date, day: dayNo(meta, date),
    legs: t.legs, // later starting numbers are not sent until they are reached
    left: t.legs.at(-1).left, thrown: t.thrown, cleared: t.cleared, visits: visits.length, photos, done: t.done,
    undo: row?.fix && !row.done ? Math.max(0, row.last + FIX - now) : 0,
    next: 864e5 - sinceMidnight(now),
    stats: { played: days.length, best: days.length ? Math.min(...days.map(x => x.darts)) : null, average: days.length ? Math.round(days.reduce((a, x) => a + x.darts, 0) / days.length) : null, streak },
    recent: days.slice(0, 7),
  };
}

async function visit(env, meta, p, body, now, undo) {
  if (typeof body.date !== 'string') throw new Fail(400, 'Bad request.');
  const past = body.past === true, { date, late } = openDate(body.date, now, past), T = await daily(meta.seed, date), today = dateAt(now);
  let row = await getPlay(env, p.id, date);
  if (past && !row?.began && !row?.done) { // starting one, or picking up a day left unfinished, uses one of the day's free goes
    const r = await env.DB.prepare(`INSERT INTO games (player, date, began) SELECT ?1, ?2, ?3 WHERE ?4 OR (SELECT COUNT(*) FROM games WHERE player = ?1 AND began = ?3) < ?5
      ON CONFLICT (player, date) DO UPDATE SET began = ?3 WHERE began IS NULL AND done = 0`).bind(p.id, date, today, p.pro ? 1 : 0, FREE).run();
    row = await getPlay(env, p.id, date);
    if (!r.meta.changes && !row?.began) throw needPro("That's your three free past challenges for today. Three more tomorrow, or go Pro for as many as you like.");
  }
  if (!row) {
    if (late) throw new Fail(410, 'That day has closed.');
    await env.DB.prepare('INSERT OR IGNORE INTO games (player, date) VALUES (?, ?)').bind(p.id, date).run();
    row = await getPlay(env, p.id, date);
  }
  const visits = JSON.parse(row.v), stale = () => new Fail(409, 'Your game moved on in another tab. This is where it stands.');
  if (body.visits !== visits.length) throw stale();
  if (row.done) throw new Fail(409, 'That ten is done.');
  let last, prev, fix, check;
  if (undo) {
    if (!row.fix || now - row.last > FIX || !visits.length) throw new Fail(409, 'Too late to undo. That score stands.');
    visits.pop(); last = row.prev; prev = 0; fix = 0;
  } else {
    const s = body.score;
    if (!Number.isInteger(s) || s < 0 || s > 180 || IMPOSSIBLE.has(s)) throw new Fail(400, "That can't be scored with three darts.");
    const left = tally(visits, T).legs.at(-1).left;
    if (body.out === true) {
      const least = fewest(left), d = body.darts;
      if (s !== left) throw new Fail(400, `You need exactly ${left} to check out.`);
      if (!least) throw new Fail(400, `${left} can't be checked out in one visit.`);
      if (!Number.isInteger(d) || d < least || d > 3) throw new Fail(400, `${left} takes at least ${least} darts to check out.`);
      if (body.marks) check = checkMarks(body, s, d);
      visits.push([s, d, 1]);
    } else visits.push([s, 3, 0]);
    last = now; prev = row.last; fix = 1;
  }
  const t = tally(visits, T);
  const r = await env.DB.prepare('UPDATE games SET v = ?, cleared = ?, darts = ?, done = ?, last = ?, prev = ?, fix = ? WHERE player = ? AND date = ? AND v = ? AND last = ?')
    .bind(JSON.stringify(visits), t.cleared, t.darts, t.done ? 1 : 0, last, prev, fix, p.id, date, row.v, row.last).run();
  if (!r.meta.changes) throw stale();
  if (undo || check) await env.DB.batch([
    undo ? env.DB.prepare('DELETE FROM outs WHERE player = ? AND date = ? AND leg >= ?').bind(p.id, date, t.cleared)
      : env.DB.prepare('INSERT OR REPLACE INTO outs VALUES (?, ?, ?, ?, ?)').bind(p.id, date, row.cleared, check.marks, check.auto),
    env.DB.prepare('UPDATE games SET photos = (SELECT COUNT(*) FROM outs WHERE player = ?1 AND date = ?2) WHERE player = ?1 AND date = ?2').bind(p.id, date),
  ]);
  return state(env, meta, p, now, date, past);
}

/* ---------- confirming a checkout: the darts found in the player's photo must make the score, with a double among them. The photo itself stays on their phone. ---------- */
function checkMarks({ marks, auto }, score, darts) {
  if (!Array.isArray(marks) || marks.length < 1 || marks.length > darts || !marks.every(m => Array.isArray(m) && m.length === 2 && m.every(v => Number.isFinite(v) && Math.abs(v) <= HALF))) throw new Fail(400, 'Mark where your darts landed.');
  if (!fitsOut(marks, score)) throw new Fail(400, "The darts you marked don't make that checkout.");
  return { marks: JSON.stringify(marks.map(m => m.map(v => Math.round(v * 10) / 10))), auto: auto === true ? 1 : 0 };
}

/* ---------- leaderboards ---------- */
const ranked = (rows, key) => { let rank = 0; return rows.map((x, i) => { if (!i || key(x) !== key(rows[i - 1])) rank = i + 1; return { rank, ...x }; }); };
const TRUE_ONLY = ' AND y.photos >= y.cleared'; // confirmed: every checkout was checked from a photo
async function world(env, meta, p, date, confirmed, now) {
  const only = confirmed ? TRUE_ONLY : '';
  const rows = (await env.DB.prepare('SELECT p.id, p.name, y.cleared, y.darts, y.photos FROM games y JOIN players p ON p.id = y.player WHERE y.date = ? AND y.cleared > 0 AND y.began IS NULL AND p.banned = 0' + only + ' ORDER BY y.cleared DESC, y.darts, p.fold LIMIT 100').bind(date).all()).results;
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM games y JOIN players p ON p.id = y.player WHERE y.date = ? AND y.cleared > 0 AND y.began IS NULL AND p.banned = 0' + only).bind(date).first();
  const out = ranked(rows, x => x.cleared + '/' + x.darts).map(({ id, ...x }) => ({ ...x, me: id === p?.id }));
  if (p && !p.banned && !out.some(x => x.me)) {
    const m = await getPlay(env, p.id, date);
    if (m?.cleared && !m.began && (!confirmed || m.photos >= m.cleared)) {
      const { b } = await env.DB.prepare('SELECT COUNT(*) b FROM games y JOIN players p ON p.id = y.player WHERE y.date = ?1 AND y.began IS NULL AND p.banned = 0 AND (y.cleared > ?2 OR (y.cleared = ?2 AND y.darts < ?3))' + only).bind(date, m.cleared, m.darts).first();
      out.push({ rank: b + 1, name: p.name, cleared: m.cleared, darts: m.darts, photos: m.photos, me: true });
    }
  }
  if (!confirmed && n < BOTS_UNTIL) {
    out.push(...await bots(meta.seed, date));
    out.sort((a, b) => b.cleared - a.cleared || a.darts - b.darts || !!a.bot - !!b.bot);
  }
  return { players: n, rows: out, date, now, first: meta.launch };
}
async function league(env, meta, p, code, now, confirmed, asked) {
  const L = await env.DB.prepare('SELECT l.* FROM leagues l JOIN members m ON m.league = l.code WHERE l.code = ? AND m.player = ?').bind(code, p.id).first();
  if (!L) throw new Fail(404, "You're not in that league.");
  const made = dateAt(L.created), first = made > meta.launch ? made : meta.launch, now_ = dateAt(now), today = boardDate(asked, now, first), monday = addDays(today, -((new Date(utc(today)).getUTCDay() + 6) % 7)), sunday = addDays(monday, 6), end = sunday < now_ ? sunday : now_;
  const [mem, plays] = (await env.DB.batch([
    env.DB.prepare('SELECT p.id, p.name FROM members m JOIN players p ON p.id = m.player WHERE m.league = ? ORDER BY p.fold').bind(code),
    env.DB.prepare('SELECT y.player, y.date, y.cleared, y.darts, y.done, y.photos FROM games y JOIN members m ON m.player = y.player WHERE m.league = ? AND y.date BETWEEN ? AND ? AND y.began IS NULL' + (confirmed ? TRUE_ONLY : '')).bind(code, monday, end),
  ])).map(r => r.results);
  const by = Object.fromEntries(mem.map(m => [m.id, { id: m.id, name: m.name, me: m.id === p.id, points: 0, days: 0, cleared: 0, darts: 0, photos: 0 }]));
  const days = {};
  for (const y of plays) {
    if (y.done) (days[y.date] ??= []).push(y);
    if (y.date === today) Object.assign(by[y.player], { cleared: y.cleared, darts: y.darts, photos: y.photos });
  }
  for (const d of Object.values(days)) // 5, 3, 2 for the top three each day, 1 for finishing; ties share the higher points
    for (const y of ranked(d.sort((a, b) => a.darts - b.darts), x => x.darts)) { by[y.player].points += [5, 3, 2][y.rank - 1] ?? 1; by[y.player].days++; }
  const all = Object.values(by), mine = L.owner === p.id, seen = x => !confirmed || x.cleared > 0, scored = x => !confirmed || x.days > 0;
  return {
    code, name: L.name, owner: mine, members: all.length, date: today, now: now_, first,
    today: ranked(all.filter(seen).sort((a, b) => b.cleared - a.cleared || a.darts - b.darts), x => x.cleared + '/' + x.darts),
    week: ranked(all.filter(scored).sort((a, b) => b.points - a.points || b.days - a.days), x => x.points + '/' + x.days),
  };
}
const mine = async (env, p) => (await env.DB.prepare('SELECT l.code, l.name FROM leagues l JOIN members m ON m.league = l.code WHERE m.player = ? ORDER BY l.name').bind(p.id).all()).results;
async function join(env, p, code) {
  const L = await env.DB.prepare('SELECT code FROM leagues WHERE code = ?').bind(code).first();
  if (!L) throw new Fail(404, 'No league has that code.');
  const have = await mine(env, p);
  if (have.some(l => l.code === code)) return;
  if (have.length >= MAX_LEAGUES) throw new Fail(400, `You can be in ${MAX_LEAGUES} leagues at most.`);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO members SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM members WHERE league = ?1) < ?3').bind(code, p.id, MAX_MEMBERS).run();
  if (!r.meta.changes) throw new Fail(400, 'That league is full.');
}

/* ---------- routes ---------- */
async function api(req, env, url) {
  const meta = await setup(env), now = Date.now(), route = req.method + ' ' + url.pathname.slice(5);
  let body = {};
  if (req.method === 'POST') {
    const text = await req.text();
    if (text.length > ({ 'POST pro': 2e4, 'POST apple': 6e4 }[route] || 2000)) throw new Fail(413, 'Too much data.');
    try { body = JSON.parse(text || '{}'); } catch { throw new Fail(400, 'Bad request.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail(400, 'Bad request.');
  }
  const code = String(body.code ?? url.searchParams.get('code') ?? '').toUpperCase();
  const confirmed = url.searchParams.get('confirmed') === '1';
  if (/^(GET|POST) comps?(\/|$)/.test(route)) { const p = await who(req, env); return compRoute(route, { env, p, pro: () => { if (!p.pro) throw needPro('501 leagues and knockouts come with Pro.'); }, body, url, now, spell, clean, rude, Fail, guard: () => guard(env, meta, req, 'league', now), lobby: c => env.LOBBY.get(env.LOBBY.idFromName(c)) }); }
  switch (route) {
    case 'POST player': { // change name
      const name = nameOf(body), p = await who(req, env);
      await env.DB.prepare('UPDATE players SET name = ?, fold = ? WHERE id = ?').bind(name, name.toLowerCase(), p.id).run().catch(taken);
      return state(env, meta, { ...p, name }, now, body.date);
    }
    case 'POST salt': { // unknown names get a made-up salt, so this doesn't say which names exist
      const fold = clean(body.name, 18).toLowerCase(), p = await env.DB.prepare('SELECT salt FROM players WHERE fold = ?').bind(fold).first();
      return { salt: p?.salt || (await sha(meta.seed + ':salt:' + fold)).slice(0, 32) };
    }
    case 'POST join': {
      if (body.agree !== true) throw new Fail(400, "Tick the box to say you're 16 or over and agree to the house rules.");
      const name = nameOf(body), salt = saltOf(body.salt), key = keyOf(body.key), code = spell(16), from = await address(req, meta, now);
      const seen = await env.DB.prepare('SELECT n FROM signups WHERE who = ?').bind(from).first();
      if (seen?.n >= ACCOUNTS_PER_DAY) throw new Fail(429, 'Too many new players from this connection today. Try again tomorrow.');
      const pass = await locked(salt, key), recover = await locked(salt, code), old = await env.DB.prepare('SELECT id, pass FROM players WHERE fold = ?').bind(name.toLowerCase()).first();
      if (old?.pass) throw new Fail(409, 'That name is taken. If it is yours, log in instead.');
      const id = old?.id || random(8);
      if (old) { // a name from before there were passwords: whoever sets one first keeps it, with its scores
        const r = await env.DB.prepare('UPDATE players SET pass = ?, salt = ?, recover = ?, token = ? WHERE id = ? AND pass IS NULL').bind(pass, salt, recover, random(32), id).run();
        if (!r.meta.changes) throw new Fail(409, 'That name is taken. Try another.');
      } else await env.DB.prepare('INSERT INTO players (id, token, name, fold, created, pass, salt, recover) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, random(32), name, name.toLowerCase(), now, pass, salt, recover).run().catch(taken);
      await env.DB.batch([
        env.DB.prepare('INSERT INTO signups VALUES (?, ?, 1) ON CONFLICT (who) DO UPDATE SET n = n + 1').bind(from, dateAt(now)),
        env.DB.prepare('DELETE FROM signups WHERE date < ?').bind(dateAt(now)),
      ]);
      const p = await env.DB.prepare(`SELECT ${FIELDS} FROM players p WHERE p.id = ?`).bind(id).first();
      return { cookie: await signIn(env, id, now), recovery: code, ...await state(env, meta, p, now) };
    }
    case 'POST login': case 'POST reset': {
      const fold = clean(body.name, 18).toLowerCase(), reset = route === 'POST reset', failed = await guard(env, meta, req, fold, now);
      const p = await env.DB.prepare(`SELECT ${FIELDS}, p.pass, p.salt, p.recover FROM players p WHERE p.fold = ?`).bind(fold).first();
      if (p && !p.pass) throw new Fail(409, 'That name has no password yet. Choose New player and set one to claim it.');
      if (!p || await locked(p.salt, reset ? tidy(body.recovery) : keyOf(body.key)) !== (reset ? p.recover : p.pass)) { await failed(); throw new Fail(401, reset ? "That name and recovery code don't match." : "That name and password don't match."); }
      let code;
      if (reset) { // a used code is replaced, and every other device is logged out
        const salt = saltOf(body.salt); code = spell(16);
        await env.DB.batch([env.DB.prepare('UPDATE players SET pass = ?, salt = ?, recover = ?, token = ? WHERE id = ?').bind(await locked(salt, keyOf(body.key)), salt, await locked(salt, code), random(32), p.id),
          env.DB.prepare('DELETE FROM sessions WHERE player = ?').bind(p.id), env.DB.prepare('DELETE FROM cameras WHERE player = ?').bind(p.id)]);
      }
      return { cookie: await signIn(env, p.id, now), recovery: code, ...await state(env, meta, p, now) };
    }
    case 'POST password': { // for players who signed up before there were passwords
      const p = await who(req, env); if (p.secure) throw new Fail(409, 'This player already has a password.');
      const salt = saltOf(body.salt), code = spell(16);
      const r = await env.DB.prepare('UPDATE players SET pass = ?, salt = ?, recover = ?, token = ? WHERE id = ? AND pass IS NULL').bind(await locked(salt, keyOf(body.key)), salt, await locked(salt, code), random(32), p.id).run();
      if (!r.meta.changes) throw new Fail(409, 'This player already has a password.');
      return { cookie: await signIn(env, p.id, now), recovery: code, ...await state(env, meta, { ...p, secure: 1 }, now, body.date) };
    }
    case 'POST delete': { // everything goes; leagues they set up pass to someone else in them
      const me = await who(req, env), failed = await guard(env, meta, req, 'delete:' + me.id, now), p = await env.DB.prepare('SELECT id, pass, salt FROM players WHERE id = ?').bind(me.id).first();
      if (p.pass && await locked(p.salt, keyOf(body.key)) !== p.pass) { await failed(); throw new Fail(401, "That password isn't right."); }
      const q = s => env.DB.prepare(s).bind(p.id);
      await quit(env, p.id);
      await env.DB.batch([...['passes', 'online', 'reports', 'outs', 'games', 'checks', 'plays', 'members', 'pairs', 'cameras', 'sessions'].map(t => q(`DELETE FROM ${t} WHERE player = ?1`)),
        q('UPDATE leagues SET owner = COALESCE((SELECT player FROM members WHERE league = code LIMIT 1), owner) WHERE owner = ?1'), q('DELETE FROM leagues WHERE owner = ?1'), q('DELETE FROM players WHERE id = ?1')]);
      return { cookie: cookie('', 0) };
    }
    case 'POST logout': { const c = cookieOf(req); if (c) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha(c)).run(); return { cookie: cookie('', 0) }; }
    case 'GET state': return state(env, meta, await who(req, env), now, url.searchParams.get('date'), url.searchParams.get('past') === '1');
    case 'GET days': { // one month of the calendar
      const p = await who(req, env), month = url.searchParams.get('month') || dateAt(now).slice(0, 7);
      if (!/^\d{4}-\d\d$/.test(month)) throw new Fail(400, 'Bad request.');
      const rows = (await env.DB.prepare("SELECT date, darts, cleared, done, began IS NOT NULL AS late FROM games WHERE player = ? AND date BETWEEN ? AND ?").bind(p.id, month + '-01', month + '-31').all()).results;
      return { month, first: FIRST, launch: meta.launch, today: dateAt(now), pro: !!p.pro, free: p.pro ? null : Math.max(0, FREE - await usedFree(env, p.id, now)), days: rows };
    }
    case 'POST pro': { // the app sends Apple's signed receipt. One purchase serves one player at a time; restoring it elsewhere moves it.
      const p = await who(req, env); let t;
      try { t = await fromApple(body.jws, env.APPLE_ROOT); } catch (e) { console.warn('purchase refused:', e.message); throw new Fail(400, "That purchase couldn't be checked with Apple. Try Restore purchase."); }
      if (t.bundleId !== BUNDLE || t.productId !== PRO || !t.originalTransactionId) throw new Fail(400, "That purchase isn't for The Oche Pro.");
      const txn = String(t.originalTransactionId), had = await env.DB.prepare('SELECT refunded FROM passes WHERE txn = ?').bind(txn).first();
      if (t.revocationDate) await env.DB.prepare('UPDATE passes SET refunded = 1 WHERE txn = ?').bind(txn).run();
      if (t.revocationDate || had?.refunded) throw new Fail(400, 'That purchase was refunded.');
      await env.DB.prepare('INSERT INTO passes (txn, player, kind, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (txn) DO UPDATE SET player = ?2').bind(txn, p.id, String(t.environment || 'Apple'), now).run();
      return { pro: true };
    }
    case 'POST apple': { // Apple tells us here when a purchase is refunded
      let n, t;
      try { n = await fromApple(body.signedPayload, env.APPLE_ROOT); if (n.data?.signedTransactionInfo) t = await fromApple(n.data.signedTransactionInfo, env.APPLE_ROOT); } catch { throw new Fail(400, 'Not from Apple.'); }
      const change = { REFUND: 1, REVOKE: 1, REFUND_REVERSED: 0 }[n.notificationType];
      if (t?.bundleId === BUNDLE && change !== undefined) await env.DB.prepare('UPDATE passes SET refunded = ? WHERE txn = ?').bind(change, String(t.originalTransactionId)).run();
      return { ok: true };
    }
    case 'POST report': { // a rude or misleading name
      const p = await who(req, env), about = clean(body.name, 24);
      if (!about) throw new Fail(400, 'Bad request.');
      if ((await env.DB.prepare('SELECT COUNT(*) n FROM reports WHERE player = ? AND at > ?').bind(p.id, now - 864e5).first()).n >= 20) throw new Fail(429, "That's enough reports for today.");
      await env.DB.prepare('INSERT OR IGNORE INTO reports VALUES (?, ?, ?)').bind(p.id, about, now).run();
      return { ok: true };
    }
    case 'POST visit': return visit(env, meta, await who(req, env), body, now, false);
    case 'POST undo': return visit(env, meta, await who(req, env), body, now, true);
    case 'GET board': return world(env, meta, await who(req, env, false), boardDate(url.searchParams.get('date'), now, meta.launch), confirmed, dateAt(now));
    case 'POST pair': {
      const p = await who(req, env), abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', c = [...crypto.getRandomValues(new Uint8Array(8))].map(x => abc[x % abc.length]).join('');
      await env.DB.batch([
        env.DB.prepare('DELETE FROM pairs WHERE player = ? OR expires < ?').bind(p.id, now), env.DB.prepare('DELETE FROM cameras WHERE expires < ?').bind(now),
        env.DB.prepare('INSERT INTO pairs (code, player, expires) VALUES (?, ?, ?)').bind(c, p.id, now + PAIR_FOR)]);
      return { code: c };
    }
    case 'GET pair': { const p = await who(req, env); return { linked: !!(await env.DB.prepare('SELECT 1 FROM pairs WHERE code = ? AND player = ? AND claimed = 1').bind(code, p.id).first()) }; }
    case 'POST pair/claim': { // each code works once
      const r = await env.DB.prepare('UPDATE pairs SET claimed = 1 WHERE code = ? AND claimed = 0 AND expires > ? RETURNING player').bind(code, now).first();
      if (!r) throw new Fail(404, 'That camera code has expired. Get a new one from your other device.');
      const token = random(24); await env.DB.prepare('INSERT INTO cameras VALUES (?, ?, ?)').bind(await sha(token), r.player, now + CAMERA_FOR).run();
      return { token };
    }
    case 'POST link': { // a code for a second device to be the camera. No account needed, so it's limited by connection
      const count = await guard(env, meta, req, 'link', now); await count(); const link = c => env.LINK.get(env.LINK.idFromName(c));
      for (let i = 0; i < 5; i++) { const c = spell(7), key = await link(c).open(); if (key) return { code: c, key }; } throw new Fail(503, 'Try again in a moment.');
    }
    case 'POST link/claim': {
      const missed = await guard(env, meta, req, 'claim', now), c = tidy(body.code), key = /^[A-Z0-9]{7}$/.test(c) ? await env.LINK.get(env.LINK.idFromName(c)).claim() : null;
      if (!key) { await missed(); throw new Fail(404, 'That camera code has been used or has expired. Get a new one from the game.'); } return { code: c, key };
    }
    case 'POST lobby': { // a new room, 40 a day at most
      const p = await who(req, env), day = dateAt(now), k = 'lobby:' + p.id, had = await env.DB.prepare('SELECT date, n FROM signups WHERE who = ?').bind(k).first();
      if (had?.date === day && had.n >= 40) throw new Fail(429, "That's enough lobbies for today.");
      await env.DB.prepare('INSERT INTO signups VALUES (?1, ?2, 1) ON CONFLICT (who) DO UPDATE SET n = CASE WHEN date = ?2 THEN n + 1 ELSE 1 END, date = ?2').bind(k, day).run();
      for (let i = 0; i < 5; i++) { const c = spell(6), got = await env.LOBBY.get(env.LOBBY.idFromName(c)).open(c, { id: p.id, name: p.name, pro: !!p.pro }); if (got) return { code: c, ...got }; }
      throw new Fail(503, 'Try again in a moment.');
    }
    case 'POST lobby/join': {
      const p = await who(req, env), c = tidy(body.code), missed = await guard(env, meta, req, 'lobby', now);
      const got = /^[A-Z0-9]{6}$/.test(c) ? await env.LOBBY.get(env.LOBBY.idFromName(c)).enter({ id: p.id, name: p.name, pro: !!p.pro }) : null;
      if (!got) { await missed(); throw new Fail(404, 'No lobby has that code. It may have closed.'); }
      if (got.not) throw new Fail(403, 'That lobby is for somebody else\'s league match.');
      if (got.full) throw new Fail(409, 'That lobby is full.');
      return { code: c, ...got };
    }
    case 'GET leagues': return { leagues: await mine(env, await who(req, env)) };
    case 'GET league': return league(env, meta, await member(req, env), code, now, confirmed, url.searchParams.get('date'));
    case 'POST league/new': {
      const p = await member(req, env), name = clean(body.name, 24);
      if (name.length < 2) throw new Fail(400, 'Give the league a name of 2 to 24 characters.');
      if (rude.hasMatch(name)) throw new Fail(400, 'Pick a cleaner name for the league.');
      if ((await mine(env, p)).length >= MAX_LEAGUES) throw new Fail(400, `You can be in ${MAX_LEAGUES} leagues at most.`);
      const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', c = [...crypto.getRandomValues(new Uint8Array(7))].map(x => abc[x % abc.length]).join('');
      await env.DB.batch([
        env.DB.prepare('INSERT INTO leagues VALUES (?, ?, ?, ?)').bind(c, name, p.id, now),
        env.DB.prepare('INSERT INTO members VALUES (?, ?)').bind(c, p.id),
      ]);
      return { code: c, leagues: await mine(env, p) };
    }
    case 'POST league/join': { const p = await member(req, env); await join(env, p, code); return { code, leagues: await mine(env, p) }; }
    case 'POST league/remove': { // leave, or the league's owner removes someone
      const p = await who(req, env), L = await env.DB.prepare('SELECT owner FROM leagues WHERE code = ?').bind(code).first(), target = String(body.id || p.id);
      if (!L || (target !== p.id && L.owner !== p.id)) throw new Fail(403, 'Only the person who set up the league can do that.');
      await env.DB.prepare('DELETE FROM members WHERE league = ? AND player = ?').bind(code, target).run();
      if (target === L.owner) await env.DB.prepare('UPDATE leagues SET owner = COALESCE((SELECT player FROM members WHERE league = ?1 LIMIT 1), owner) WHERE code = ?1').bind(code).run();
      await env.DB.prepare('DELETE FROM leagues WHERE code = ?1 AND NOT EXISTS (SELECT 1 FROM members WHERE league = ?1)').bind(code).run();
      return { leagues: await mine(env, p) };
    }
  }
  throw new Fail(404, 'Not found.');
}

// Nightly: clears expired security records, whether or not anyone is playing.
async function tidyUp(env, now) {
  await setup(env); const q = (s, ...v) => env.DB.prepare(s).bind(...v);
  await env.DB.batch([q('DELETE FROM signups WHERE date < ?', dateAt(now)), q('DELETE FROM online WHERE date < ?', dateAt(now)), q('DELETE FROM tries WHERE slot < ?', Math.floor(now / 9e5) - 1),
    q('DELETE FROM pairs WHERE expires < ?', now), q('DELETE FROM cameras WHERE expires < ?', now), q('DELETE FROM sessions WHERE expires < ?', now)]);
}

export default {
  async scheduled(event, env) { await tidyUp(env, Date.now()); },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    if (url.pathname === '/api/link/live') { const c = tidy(url.searchParams.get('code')); if (req.headers.get('upgrade') !== 'websocket' || !/^[A-Z0-9]{7}$/.test(c)) return json({ error: 'Not allowed.' }, 403); return env.LINK.get(env.LINK.idFromName(c)).fetch(req); }
    if (url.pathname === '/api/lobby/live') { // the live connection to a room, opened with a one-time ticket
      const c = tidy(url.searchParams.get('code'));
      if (req.headers.get('upgrade') !== 'websocket' || !/^[A-Z0-9]{6}$/.test(c)) return json({ error: 'Not allowed.' }, 403);
      return env.LOBBY.get(env.LOBBY.idFromName(c)).fetch(req);
    }
    if (req.method === 'POST' && req.headers.get('origin') && req.headers.get('origin') !== url.origin) return json({ error: 'Not allowed.' }, 403);
    try { const { cookie: set, ...data } = await api(req, env, url), res = json(data); if (set) res.headers.set('set-cookie', set); return res; }
    catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      console.error(e); return json({ error: 'Something went wrong. Try again.' }, 500);
    }
  },
};
