// The Daily Oche: every rule that matters is enforced here, never in the page.
import { fits, HALF } from '../public/rules.js';

const FIX = 20_000;          // how long the latest score can be undone
const GRACE = 2 * 3600_000;  // finish a game that was under way at midnight
const ZONE = 'Europe/London';
const ACCOUNTS_PER_DAY = 20;  // new players per connection per day
const KEEP_PHOTOS = 3;       // days
const MAX_PHOTO = 300_000;   // characters of base64, about 220 KB
const PAIR_FOR = 10 * 60_000, CAMERA_FOR = 12 * 3600_000; // a camera code lasts ten minutes, a linked camera twelve hours
const CAMERA_MAY = ['GET state', 'POST visit', 'POST undo'];
const MAX_LEAGUES = 10, MAX_MEMBERS = 100;
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
const SHAPES = ['SSS', 'SSS', 'SSS', 'DSS', 'TSS', 'TSS', 'TSD', 'TTS', 'TTS', 'TTD'];
const N = SHAPES.length;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, fold TEXT UNIQUE NOT NULL, banned INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS plays (player TEXT NOT NULL, date TEXT NOT NULL, v TEXT NOT NULL DEFAULT '[]', cleared INTEGER NOT NULL DEFAULT 0, darts INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, last INTEGER NOT NULL DEFAULT 0, prev INTEGER NOT NULL DEFAULT 0, fix INTEGER NOT NULL DEFAULT 0, photos INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player, date))`,
  `CREATE TABLE IF NOT EXISTS photos (player TEXT NOT NULL, date TEXT NOT NULL, round INTEGER NOT NULL, img TEXT NOT NULL, marks TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, auto INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player, date, round))`,
  `CREATE INDEX IF NOT EXISTS photos_date ON photos (date)`,
  `CREATE INDEX IF NOT EXISTS plays_board ON plays (date, cleared DESC, darts)`,
  `CREATE TABLE IF NOT EXISTS leagues (code TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members (league TEXT NOT NULL, player TEXT NOT NULL, PRIMARY KEY (league, player))`,
  `CREATE INDEX IF NOT EXISTS members_player ON members (player)`,
  `CREATE TABLE IF NOT EXISTS pairs (code TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS cameras (token TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, player TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tries (who TEXT PRIMARY KEY, slot INTEGER NOT NULL, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS signups (who TEXT PRIMARY KEY, date TEXT NOT NULL, n INTEGER NOT NULL)`,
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
    if (!(await env.DB.prepare("SELECT 1 FROM pragma_table_info('photos') WHERE name = 'auto'").first())) await env.DB.prepare('ALTER TABLE photos ADD COLUMN auto INTEGER NOT NULL DEFAULT 0').run(); // sites set up with the first version
    const have = new Set((await env.DB.prepare("SELECT name FROM pragma_table_info('players')").all()).results.map(r => r.name)); // passwords came later
    for (const c of ['pass', 'salt', 'recover']) if (!have.has(c)) await env.DB.prepare(`ALTER TABLE players ADD COLUMN ${c} TEXT`).run().catch(e => { if (!/duplicate/i.test(String(e))) throw e; });
    await env.DB.batch([['seed', random(32)], ['launch', dateAt(Date.now())]].map(([k, v]) => env.DB.prepare('INSERT OR IGNORE INTO meta VALUES (?, ?)').bind(k, v)));
    return Object.fromEntries((await env.DB.prepare('SELECT k, v FROM meta').all()).results.map(r => [r.k, r.v]));
  })().catch(e => { boot = undefined; throw e; });
}

/* ---------- the day's ten targets: the secret seed means nobody can work out tomorrow's ---------- */
const worth = b => ({ S: 1, D: 2, T: 3 })[b[0]] * +b.slice(1);
export async function daily(seed, date) {
  let h = parseInt((await sha(seed + ':' + date)).slice(0, 8), 16);
  const r = () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const n = (a, b) => a + Math.floor(r() * (b - a + 1)), seen = new Set(), out = [];
  for (const shape of SHAPES) {
    let route, sum;
    do { route = [...shape].map(k => k + (k === 'T' ? n(15, 20) : n(1, 20))); sum = route.reduce((a, b) => a + worth(b), 0); } while (seen.has(sum) || sum < 15);
    seen.add(sum); out.push({ route, sum });
  }
  return out;
}

/* ---------- computer players: always labelled, never given a place, never counted as players ---------- */
const BOTS = [['The Machine', .62], ['Treble Trouble', .5], ['Steady Eddie Bot', .42], ['Robo Oche', .36], ['Bullseye Bot', .31], ['Shanghai Sam 3000', .27], ['Checkout Chip', .23], ['The Pub Regular', .19], ['Wire Finder', .16], ['Bounce-Out Bot', .13]];
const BOTS_UNTIL = 30; // they step aside once this many real people have played that day
async function bots(seed, date) {
  let h = parseInt((await sha(seed + ':bots:' + date)).slice(0, 8), 16);
  const r = () => { h = h + 0x6D2B79F5 | 0; let t = Math.imul(h ^ h >>> 15, 1 | h); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return BOTS.map(([name, skill]) => {
    let visits = 0; // the chance of hitting falls as the rounds get harder
    for (let i = 0; i < N; i++) { const p = skill * (1.15 - .06 * i); let n = 1; while (n < 25 && r() > p) n++; visits += n; }
    return { bot: true, name, cleared: N, darts: 3 * visits };
  });
}

/* ---------- who is asking ---------- */
const COOKIE = '__Host-oche', STAY = 365 * 864e5;
const cookieOf = req => new RegExp('(?:^|; )' + COOKIE + '=([0-9a-f]{48})').exec(req.headers.get('cookie') || '')?.[1];
const cookie = (t, ms) => `${COOKIE}=${t}; Path=/; Max-Age=${ms / 1000}; HttpOnly; Secure; SameSite=Lax`; // the page's own scripts can't read it, and browsers keep it
const FIELDS = 'p.id, p.name, p.banned, p.pass IS NOT NULL AS secure';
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
function nameOf(body) {
  const name = clean(body.name, 18);
  if (name.length < 2) throw new Fail(400, 'Use a name of 2 to 18 characters.');
  return name;
}
const taken = e => { if (/UNIQUE/i.test(String(e))) throw new Fail(409, 'That name is taken. Try another.'); throw e; };

/* ---------- a player's game ---------- */
const tally = (visits, T) => { // flat list of totals -> rounds
  const rounds = [[]]; let c = 0;
  for (const x of visits) { rounds[c].push(x); if (x === T[c].sum) { c++; if (c < N) rounds.push([]); } }
  return { rounds, cleared: c, darts: 3 * rounds.slice(0, c).reduce((a, r) => a + r.length, 0) };
};
function openDate(asked, now) { // today, or yesterday for a short while after midnight
  const t = dateAt(now);
  if (!asked || asked === t) return { date: t, late: false };
  if (asked === addDays(t, -1) && sinceMidnight(now) < GRACE) return { date: asked, late: true };
  throw new Fail(410, 'That day has closed.');
}
const getPlay = (env, id, date) => env.DB.prepare('SELECT * FROM plays WHERE player = ? AND date = ?').bind(id, date).first();

async function state(env, meta, p, now, asked) {
  let { date, late } = openDate(asked, now), row = await getPlay(env, p.id, date);
  if (late && (!row || row.done)) { date = dateAt(now); row = await getPlay(env, p.id, date); }
  const T = await daily(meta.seed, date), visits = row ? JSON.parse(row.v) : [], t = tally(visits, T);
  const past = (await env.DB.prepare('SELECT date, darts FROM plays WHERE player = ? AND done = 1 ORDER BY date DESC').bind(p.id).all()).results;
  const photos = row?.photos ? (await env.DB.prepare('SELECT round FROM photos WHERE player = ? AND date = ?').bind(p.id, date).all()).results.map(x => x.round) : [];
  const has = new Set(past.map(x => x.date)); let d = dateAt(now), streak = 0;
  if (!has.has(d)) d = addDays(d, -1);
  while (has.has(d)) { streak++; d = addDays(d, -1); }
  return {
    name: p.name, secure: !!p.secure, date, day: Math.round((utc(date) - utc(meta.launch)) / 864e5) + 1,
    targets: T.slice(0, t.cleared + 1), // later targets are not sent until they are reached
    rounds: t.rounds, cleared: t.cleared, visits: visits.length, photos, done: t.cleared === N,
    undo: row?.fix && !row.done ? Math.max(0, row.last + FIX - now) : 0,
    next: 864e5 - sinceMidnight(now),
    stats: { played: past.length, best: past.length ? Math.min(...past.map(x => x.darts)) : null, average: past.length ? Math.round(past.reduce((a, x) => a + x.darts, 0) / past.length) : null, streak },
  };
}

async function visit(env, meta, p, body, now, undo) {
  if (typeof body.date !== 'string') throw new Fail(400, 'Bad request.');
  const { date, late } = openDate(body.date, now), T = await daily(meta.seed, date);
  let row = await getPlay(env, p.id, date);
  if (!row) {
    if (late) throw new Fail(410, 'That day has closed.');
    await env.DB.prepare('INSERT OR IGNORE INTO plays (player, date) VALUES (?, ?)').bind(p.id, date).run();
    row = await getPlay(env, p.id, date);
  }
  const visits = JSON.parse(row.v), stale = () => new Fail(409, 'Your game moved on in another tab. This is where it stands.');
  if (body.visits !== visits.length) throw stale();
  if (row.done) throw new Fail(409, "Today's ten are done.");
  let last, prev, fix, pic;
  if (undo) {
    if (!row.fix || now - row.last > FIX || !visits.length) throw new Fail(409, 'Too late to undo. That score stands.');
    visits.pop(); last = row.prev; prev = 0; fix = 0;
  } else {
    const s = body.score;
    if (!Number.isInteger(s) || s < 0 || s > 180 || IMPOSSIBLE.has(s)) throw new Fail(400, "That can't be scored with three darts.");
    if (body.photo && s === T[row.cleared].sum) pic = await checkPhoto(env, body, s);
    visits.push(s); last = now; prev = row.last; fix = 1;
  }
  const t = tally(visits, T);
  const r = await env.DB.prepare('UPDATE plays SET v = ?, cleared = ?, darts = ?, done = ?, last = ?, prev = ?, fix = ? WHERE player = ? AND date = ? AND v = ? AND last = ?')
    .bind(JSON.stringify(visits), t.cleared, t.darts, t.cleared === N ? 1 : 0, last, prev, fix, p.id, date, row.v, row.last).run();
  if (!r.meta.changes) throw stale();
  if (undo || pic) await env.DB.batch([
    undo ? env.DB.prepare('DELETE FROM photos WHERE player = ? AND date = ? AND round >= ?').bind(p.id, date, t.cleared)
      : env.DB.prepare('INSERT OR REPLACE INTO photos VALUES (?, ?, ?, ?, ?, ?, ?)').bind(p.id, date, row.cleared, pic.photo, pic.marks, pic.hash, pic.auto),
    env.DB.prepare('UPDATE plays SET photos = (SELECT COUNT(*) FROM photos WHERE player = ?1 AND date = ?2) WHERE player = ?1 AND date = ?2').bind(p.id, date),
    env.DB.prepare('DELETE FROM photos WHERE date < ?').bind(addDays(dateAt(now), -KEEP_PHOTOS)),
  ]);
  return state(env, meta, p, now, date);
}

/* ---------- photo of a hit: the marked darts must make the score ---------- */
async function checkPhoto(env, body, score) {
  const { photo, marks } = body;
  if (typeof photo !== 'string' || photo.length > MAX_PHOTO || !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(photo)) throw new Fail(400, "That photo didn't work. Take it again.");
  if (!Array.isArray(marks) || marks.length < 1 || marks.length > 3 || !marks.every(m => Array.isArray(m) && m.length === 2 && m.every(v => Number.isFinite(v) && Math.abs(v) <= HALF))) throw new Fail(400, 'Mark where your darts landed.');
  if (!fits(marks, score)) throw new Fail(400, "The darts you marked don't make that score.");
  const hash = await sha(photo);
  if (await env.DB.prepare('SELECT 1 FROM photos WHERE hash = ?').bind(hash).first()) throw new Fail(400, 'That photo has been used before.');
  return { photo, marks: JSON.stringify(marks.map(m => m.map(v => Math.round(v * 10) / 10))), hash, auto: body.auto === true ? 1 : 0 };
}
async function proof(env, meta, p, code, id, round, now) { // league mates only, and only for rounds the viewer has finished
  const both = await env.DB.prepare('SELECT COUNT(*) n FROM members WHERE league = ?1 AND player IN (?2, ?3)').bind(code, p.id, id).first();
  if (both.n !== (id === p.id ? 1 : 2)) throw new Fail(404, "You're not in that league.");
  const date = dateAt(now), mine = await getPlay(env, p.id, date), limit = id === p.id ? N : mine?.cleared || 0;
  const rounds = (await env.DB.prepare('SELECT round FROM photos WHERE player = ? AND date = ? AND round < ? ORDER BY round').bind(id, date, limit).all()).results.map(x => x.round);
  if (!Number.isInteger(round)) return { rounds, limit };
  if (!rounds.includes(round)) throw new Fail(404, 'No photo for that round.');
  const x = await env.DB.prepare('SELECT img, marks, auto FROM photos WHERE player = ? AND date = ? AND round = ?').bind(id, date, round).first();
  return { img: x.img, marks: JSON.parse(x.marks), auto: !!x.auto, target: (await daily(meta.seed, date))[round].sum };
}

/* ---------- leaderboards ---------- */
const ranked = (rows, key) => { let rank = 0; return rows.map((x, i) => { if (!i || key(x) !== key(rows[i - 1])) rank = i + 1; return { rank, ...x }; }); };
const TRUE_ONLY = ' AND y.photos >= y.cleared'; // confirmed: a photo for every hit
async function world(env, meta, p, date, confirmed) {
  const only = confirmed ? TRUE_ONLY : '';
  const rows = (await env.DB.prepare('SELECT p.id, p.name, y.cleared, y.darts, y.photos FROM plays y JOIN players p ON p.id = y.player WHERE y.date = ? AND y.cleared > 0 AND p.banned = 0' + only + ' ORDER BY y.cleared DESC, y.darts, p.fold LIMIT 100').bind(date).all()).results;
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM plays y JOIN players p ON p.id = y.player WHERE y.date = ? AND y.cleared > 0 AND p.banned = 0' + only).bind(date).first();
  const out = ranked(rows, x => x.cleared + '/' + x.darts).map(({ id, ...x }) => ({ ...x, me: id === p?.id }));
  if (p && !p.banned && !out.some(x => x.me)) {
    const m = await getPlay(env, p.id, date);
    if (m?.cleared && (!confirmed || m.photos >= m.cleared)) {
      const { b } = await env.DB.prepare('SELECT COUNT(*) b FROM plays y JOIN players p ON p.id = y.player WHERE y.date = ?1 AND p.banned = 0 AND (y.cleared > ?2 OR (y.cleared = ?2 AND y.darts < ?3))' + only).bind(date, m.cleared, m.darts).first();
      out.push({ rank: b + 1, name: p.name, cleared: m.cleared, darts: m.darts, photos: m.photos, me: true });
    }
  }
  if (!confirmed && n < BOTS_UNTIL) {
    out.push(...await bots(meta.seed, date));
    out.sort((a, b) => b.cleared - a.cleared || a.darts - b.darts || !!a.bot - !!b.bot);
  }
  return { players: n, rows: out };
}
async function league(env, p, code, now, confirmed) {
  const L = await env.DB.prepare('SELECT l.* FROM leagues l JOIN members m ON m.league = l.code WHERE l.code = ? AND m.player = ?').bind(code, p.id).first();
  if (!L) throw new Fail(404, "You're not in that league.");
  const today = dateAt(now), monday = addDays(today, -((new Date(utc(today)).getUTCDay() + 6) % 7));
  const [mem, plays] = (await env.DB.batch([
    env.DB.prepare('SELECT p.id, p.name FROM members m JOIN players p ON p.id = m.player WHERE m.league = ? ORDER BY p.fold').bind(code),
    env.DB.prepare('SELECT y.player, y.date, y.cleared, y.darts, y.done, y.photos FROM plays y JOIN members m ON m.player = y.player WHERE m.league = ? AND y.date BETWEEN ? AND ?' + (confirmed ? TRUE_ONLY : '')).bind(code, monday, today),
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
    code, name: L.name, owner: mine, members: all.length,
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
    if (text.length > (url.pathname === '/api/visit' ? MAX_PHOTO + 2000 : 2000)) throw new Fail(413, 'Too much data.');
    try { body = JSON.parse(text || '{}'); } catch { throw new Fail(400, 'Bad request.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Fail(400, 'Bad request.');
  }
  const code = String(body.code ?? url.searchParams.get('code') ?? '').toUpperCase();
  const confirmed = url.searchParams.get('confirmed') === '1';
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
      await env.DB.batch([...['photos', 'plays', 'members', 'pairs', 'cameras', 'sessions'].map(t => q(`DELETE FROM ${t} WHERE player = ?1`)),
        q('UPDATE leagues SET owner = COALESCE((SELECT player FROM members WHERE league = code LIMIT 1), owner) WHERE owner = ?1'), q('DELETE FROM leagues WHERE owner = ?1'), q('DELETE FROM players WHERE id = ?1')]);
      return { cookie: cookie('', 0) };
    }
    case 'POST logout': { const c = cookieOf(req); if (c) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha(c)).run(); return { cookie: cookie('', 0) }; }
    case 'GET state': return state(env, meta, await who(req, env), now, url.searchParams.get('date'));
    case 'POST visit': return visit(env, meta, await who(req, env), body, now, false);
    case 'POST undo': return visit(env, meta, await who(req, env), body, now, true);
    case 'GET board': return world(env, meta, await who(req, env, false), openDate(url.searchParams.get('date'), now).date, confirmed);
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
    case 'GET proof': return proof(env, meta, await who(req, env), code, String(url.searchParams.get('id')), url.searchParams.has('round') ? +url.searchParams.get('round') : null, now);
    case 'GET leagues': return { leagues: await mine(env, await who(req, env)) };
    case 'GET league': return league(env, await who(req, env), code, now, confirmed);
    case 'POST league/new': {
      const p = await who(req, env), name = clean(body.name, 24);
      if (name.length < 2) throw new Fail(400, 'Give the league a name of 2 to 24 characters.');
      if ((await mine(env, p)).length >= MAX_LEAGUES) throw new Fail(400, `You can be in ${MAX_LEAGUES} leagues at most.`);
      const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', c = [...crypto.getRandomValues(new Uint8Array(7))].map(x => abc[x % abc.length]).join('');
      await env.DB.batch([
        env.DB.prepare('INSERT INTO leagues VALUES (?, ?, ?, ?)').bind(c, name, p.id, now),
        env.DB.prepare('INSERT INTO members VALUES (?, ?)').bind(c, p.id),
      ]);
      return { code: c, leagues: await mine(env, p) };
    }
    case 'POST league/join': { const p = await who(req, env); await join(env, p, code); return { code, leagues: await mine(env, p) }; }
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

// Nightly: clears old photos and expired security records, whether or not anyone is playing.
async function tidyUp(env, now) {
  await setup(env); const day = n => addDays(dateAt(now), -n), q = (s, ...v) => env.DB.prepare(s).bind(...v);
  await env.DB.batch([q('DELETE FROM photos WHERE date < ?', day(KEEP_PHOTOS)), q('DELETE FROM signups WHERE date < ?', dateAt(now)), q('DELETE FROM tries WHERE slot < ?', Math.floor(now / 9e5) - 1),
    q('DELETE FROM pairs WHERE expires < ?', now), q('DELETE FROM cameras WHERE expires < ?', now), q('DELETE FROM sessions WHERE expires < ?', now)]);
}

export default {
  async scheduled(event, env) { await tidyUp(env, Date.now()); },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    if (req.method === 'POST' && req.headers.get('origin') && req.headers.get('origin') !== url.origin) return json({ error: 'Not allowed.' }, 403);
    try { const { cookie: set, ...data } = await api(req, env, url), res = json(data); if (set) res.headers.set('set-cookie', set); return res; }
    catch (e) {
      if (e instanceof Fail) return json({ error: e.message }, e.status);
      console.error(e); return json({ error: 'Something went wrong. Try again.' }, 500);
    }
  },
};
