// A live room for friends playing on their own phones. The room holds the game: phones send what was thrown, and every rule is checked here.
import { DurableObject } from 'cloudflare:workers';
import { fewest, fitsOut, HALF } from '../public/rules.js';
import { GAMES, IMPOSSIBLE, replay, numbers, tenNumbers, nearest } from '../public/games.js';
import { TOP, botName, botMove, bullThrow } from '../public/bot.js';
import { settle, roomGone } from './comps.js';

const MAX = 6, STALE = 32_000, IDLE = 6 * 3600_000, TICKET = 60_000, FREE_LEGS = 3, CLAIM = 120_000, REPORT = 15_000, SHOWN = 4500; // SHOWN: how long the coin or the bull throws stay up before the first dart
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const id = () => [...crypto.getRandomValues(new Uint8Array(5))].map(x => x.toString(16).padStart(2, '0')).join('');
class No extends Error { constructor(why, pro) { super(why); this.pro = pro; } } // pro: what would get past it is going Pro
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.pace = new Map();
    ctx.blockConcurrencyWhile(async () => { this.L = await ctx.storage.get('lobby') ?? null; if (this.L) this.L.mode ??= 'one'; });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /* ---- getting in: the main server has already checked who this is ---- */
  async open(code, p, fix) { // fix: the league or knockout match this room is for, which only its two players can enter
    if (this.L) return null;
    this.L = { code, host: null, members: [], list: [{ kind: '501', legs: 1, start: 501 }], mode: 'one', ...(fix ? { mode: 'fix', fix, list: [{ kind: '501', legs: fix.first * 2 - 1, start: fix.start }] } : {}), phase: 'room', verify: !!fix?.verify, at: Date.now() };
    return this.enter(p);
  }
  async enter(p) {
    const L = this.L; if (!L) return null; if (L.fix && p.id !== L.fix.a && p.id !== L.fix.b) return { not: true };
    let m = L.members.find(x => x.key === p.id);
    if (!m) { if (L.members.length >= MAX) return { full: true }; m = { id: id(), key: p.id, name: p.name }; L.members.push(m); }
    m.name = L.members.some(x => x !== m && x.name === p.name) ? p.name + ' 2' : p.name; m.left = false; m.pro = !!p.pro; await this.count(m); L.host ??= m.id;
    const ticket = id() + id() + id(); await this.ctx.storage.put('t:' + ticket, { m: m.id, until: Date.now() + TICKET }); await this.save(); return { ticket };
  }
  async fetch(req) {
    const t = new URL(req.url).searchParams.get('ticket') || '', k = 't:' + t.slice(0, 40), pass = await this.ctx.storage.get(k); await this.ctx.storage.delete(k);
    if (!this.L || !pass || pass.until < Date.now() || !this.L.members.some(m => m.id === pass.m)) return new Response('No entry', { status: 403 });
    const [mine, theirs] = Object.values(new WebSocketPair()); this.ctx.acceptWebSocket(theirs); theirs.serializeAttachment({ m: pass.m, at: Date.now() });
    await this.save(); return new Response(null, { status: 101, webSocket: mine });
  }

  /* ---- free players get three online legs a day. A leg counts once it starts, and only when there's another person in it ---- */
  async count(m) { if (m.key) m.legs = m.pro ? null : Math.max(0, FREE_LEGS - ((await this.env.DB.prepare('SELECT n FROM online WHERE player = ? AND date = ?').bind(m.key, today()).first())?.n ?? 0)); }
  async use(m) { // takes one, or says there are none left
    const r = await this.env.DB.prepare('INSERT INTO online VALUES (?1, ?2, 1) ON CONFLICT (player, date) DO UPDATE SET n = n + 1 WHERE n < ?3').bind(m.key, today(), FREE_LEGS).run(); await this.count(m); return r.meta.changes > 0;
  }

  /* ---- who's here ---- */
  // a phone that has lost signal doesn't say so: it just stops answering, so anyone not heard from for half a minute counts as away
  here(skip) { const now = Date.now(), heard = w => Math.max(+(this.ctx.getWebSocketAutoResponseTimestamp(w) ?? 0), w.deserializeAttachment()?.at ?? 0);
    return new Set(this.ctx.getWebSockets().filter(w => w !== skip && w.readyState === 1 && now - heard(w) < STALE).map(w => w.deserializeAttachment()?.m)); }
  boss(here) { const L = this.L, ok = m => m && m.key && here.has(m.id); return (ok(L.members.find(m => m.id === L.host)) ? L.host : L.members.find(ok)?.id) ?? L.host; } // if whoever set it up drops off, someone else can keep things moving
  async save(skip) {
    const L = this.L; if (!L) return; L.at = Date.now(); const here = this.here(skip), boss = this.boss(here);
    for (const m of L.members) if (m.key) { if (here.has(m.id)) m.away = null; else m.away ??= Date.now(); }
    this.plan(here); await this.ctx.storage.put('lobby', L); await this.wake();
    const { set, thrown, members, botAt, match, fix, ...rest } = L, view = { ...rest, fix: fix && { comp: fix.comp, title: fix.title, kind: fix.kind, first: fix.first, other: fix.other }, boss, set, thrown, legs: match?.legs?.map(x => ({ kind: x.kind, start: x.start })), ids: match?.ids, order: match?.order, members: members.map(m => ({ id: m.id, name: m.name, level: m.level, pro: m.pro, free: m.legs, here: m.level !== undefined || here.has(m.id), points: m.points ?? 0, playing: !!match?.ids.includes(m.id), gone: !!m.gone, away: m.away ?? null, claim: CLAIM })) };
    for (const w of this.ctx.getWebSockets()) if (w !== skip && w.readyState === 1) try { w.send(JSON.stringify({ t: 'lobby', me: w.deserializeAttachment().m, lobby: view })); } catch {}
  }

  /* ---- what people can do ---- */
  async webSocketMessage(ws, raw) {
    const me = ws.deserializeAttachment()?.m, now = Date.now(), p = (this.pace.get(me) ?? []).filter(t => now - t < 5000); p.push(now); this.pace.set(me, p);
    if (typeof raw !== 'string' || raw.length > 2000 || p.length > 100) return;
    if (me) ws.serializeAttachment({ m: me, at: now });
    try {
      const a = JSON.parse(raw); if (!this.L || !this.L.members.some(m => m.id === me)) throw new No('This lobby has closed.');
      if (await this.act(me, a, this.boss(this.here()) === me) !== false) await this.save();
    } catch (e) { if (!(e instanceof No) && !(e instanceof SyntaxError)) console.error(e); try { ws.send(JSON.stringify({ t: 'no', why: e instanceof No ? e.message : 'That didn\'t work. Try again.', pro: e.pro })); } catch {} }
  }
  async act(me, a, boss) {
    const L = this.L; if (L.fix && ['mode', 'list', 'bot', 'decider', 'verify'].includes(a.t)) return false; if (L.fix && a.t === 'start') boss = true;
    const room = () => { if (!boss) throw new No('Only the host can do that.'); if (L.phase !== 'room') throw new No('Finish this match first.'); };
    switch (a.t) {
      case 'mode': { room(); if (!['one', 'list', 'ten'].includes(a.mode)) return false;
        if (a.mode !== 'one' && !this.pro(me)) throw new No(a.mode === 'ten' ? 'Random ten comes with Pro.' : 'Playlists come with Pro.', true);
        L.mode = a.mode; if (a.mode === 'one') L.list = [L.list[0] ?? { kind: '501', legs: 1, start: 501 }]; return; }
      case 'list': { // the playlist: 501, Killer and Around the Clock, with how many legs of each
        room(); if (!Array.isArray(a.list) || a.list.length > 12) throw new No('Twelve rows at most.'); if (L.mode === 'ten' || L.mode === 'one' && a.list.length !== 1) return false;
        L.list = a.list.map(x => { if (!['501', 'killer', 'clock'].includes(x?.kind) || !whole(x.legs, 1, 9)) throw new No("That can't go in a playlist.");
          return { kind: x.kind, legs: x.legs, ...(x.kind === '501' ? { start: [301, 501, 701].includes(x.start) ? x.start : 501 } : x.kind === 'killer' ? { lives: [3, 5].includes(x.lives) ? x.lives : 3 } : { jump: x.jump === true }) }; });
        return;
      }
      case 'bot': { room(); if (!whole(a.level, 1, TOP)) return false; let m = L.members.find(x => x.id === a.id && x.level !== undefined);
        if (!m) { if (L.members.length >= MAX) throw new No(`${MAX} players at most.`); m = { id: id() }; L.members.push(m); }
        m.level = a.level; const base = botName(a.level), used = L.members.filter(x => x !== m).map(x => x.name); let n = 1; while (used.includes(n > 1 ? `${base} ${n}` : base)) n++; m.name = n > 1 ? `${base} ${n}` : base; return; }
      case 'verify': room(); L.verify = a.on === true; return;
      case 'toss': return this.toss(me, a, boss || !!L.fix);
      case 'bull': return this.bull(me, a);
      case 'kick': { if (!boss || a.id === me) throw new No('Only the host can do that.');
        if (L.fix && !(Date.now() - (L.members.find(m => m.id === a.id)?.away ?? Infinity) >= CLAIM)) throw new No("You can claim the match once they've been away for two minutes."); return this.drop(a.id, true); }
      case 'leave': return this.drop(me, false);
      case 'start': { room(); const here = this.here(), ids = L.members.filter(m => m.level !== undefined || here.has(m.id)).map(m => m.id);
        if (ids.length < 2) throw new No('You need someone to play. Invite a mate or add the computer.'); if (L.mode !== 'ten' && !L.list.length) throw new No('Add a game first.');
        if (L.mode !== 'one' && !this.pro(me)) throw new No(L.mode === 'ten' ? 'Random ten comes with Pro.' : 'Playlists come with Pro.', true);
        const people = L.members.filter(m => m.key && ids.includes(m.id)), need = L.mode === 'ten' ? 1 : L.list.reduce((n, x) => n + x.legs, 0);
        if (people.length > 1 && !L.fix) for (const m of people) { await this.count(m); if (m.legs !== null && m.legs < need) throw new No(m.id === me ? `You have ${plural(m.legs, 'free online leg')} left today, and this is ${need}.` : `${m.name} has ${plural(m.legs, 'free online leg')} left today, and this is ${need}. Play fewer legs, or they can go Pro.`, m.id === me); }
        for (const m of L.members) { m.points = 0; m.gone = false; }
        L.match = { ids, legs: L.mode === 'ten' ? [{ kind: 'ten' }] : L.list.flatMap(({ legs, ...x }) => Array(legs).fill(x)) }; L.leg = 0; L.results = []; return this.deal(); }
      case 'next': if (L.phase !== 'between') return false; L.leg++; return this.deal();
      case 'decider': { if (!boss || L.phase !== 'over' || !L.level) return false; L.match.only = L.level; L.match.legs.push({ kind: '501', start: 301, decider: true }); L.match.tossed = false; L.leg++; L.level = null; return this.deal(); }
      case 'room': if (L.phase === 'room') return false; if (L.fix) { if (L.phase !== 'over') return false; await this.report(); return; } if (!boss) throw new No('Only the host can do that.'); return this.toRoom();
      case 'throw': return this.thrown_(me, a);
      case 'undo': return this.undo(me);
      case 'look': return; // somebody has been waiting a while: check who's still here
    }
    return false;
  }
  toRoom() { const L = this.L; L.phase = 'room'; L.match = L.set = L.thrown = L.toss = L.tossAt = null; L.members = L.members.filter(m => !m.left); for (const m of L.members) m.gone = false; }
  async drop(who, kicked) { // leaves for good, and out of any match under way
    const L = this.L, m = L.members.find(x => x.id === who); if (!m) return false;
    for (const w of this.ctx.getWebSockets()) if (w.deserializeAttachment()?.m === who) { try { w.send(JSON.stringify({ t: 'bye', kicked })); w.serializeAttachment({ m: null }); w.close(1000, 'bye'); } catch {} }
    const playing = L.match?.ids.includes(who); m.left = true;
    if (L.host === who) L.host = L.members.find(x => x.key && !x.left)?.id ?? null;
    if (!playing) L.members = L.members.filter(x => x !== m);
    else if (!m.gone) { m.gone = true; const i = L.match.order.indexOf(who); if (L.phase === 'between' && L.match.ids.filter(x => !L.members.find(q => q.id === x)?.gone).length < 2) this.end(); // walked out between legs
      if (L.phase === 'toss') { const T = L.toss; T.ids = T.ids.filter(x => x !== who); delete T.throws[who]; if (T.ids.length < 2) this.end(); else if (T.won === who) { T.won = null; L.tossAt = null; L.match.tossed = false; T.how = null; T.throws = {}; } else if (T.how === 'bull' && !T.won) this.nearest(); }
      if (L.phase === 'play' && i >= 0) { L.thrown.push({ gone: i }); if (L.set.kind === 'ten' && L.match.order.some((x, k) => this.level(k) === undefined && !L.members.find(q => q.id === x)?.gone)) this.keepUp(); this.check(); } }
    if (L.fix && L.phase === 'over') await this.report();
    if (!L.members.some(x => x.key && !x.left)) { if (L.fix) await roomGone(this.env, L.fix.id); await this.ctx.storage.deleteAll(); await this.ctx.storage.deleteAlarm(); this.L = null; }
  }

  /* ---- playing ---- */
  pro(who) { return !!this.L.members.find(m => m.id === who)?.pro; }
  async deal() { // sets up the next leg, with the throw moving round each time
    const L = this.L, M = L.match, x = M.legs[L.leg], on = M.ids.filter(i => !L.members.find(m => m.id === i)?.gone && (!M.only || M.only.includes(i)));
    if (on.length < 2) return this.end();
    if (x.kind === '501' && !M.tossed) { M.order = on; L.phase = 'toss'; L.toss = { ids: on, how: null, throws: {}, round: 1, won: null }; L.set = L.thrown = null; return; } // who starts? The throw moves round from there
    const people = on.map(i => L.members.find(m => m.id === i)).filter(m => m.key);
    if (!x.decider && !L.fix && people.length > 1) for (const m of people) if (!m.pro && !await this.use(m)) { m.gone = true; on.splice(on.indexOf(m.id), 1); } // used their last one in another lobby meanwhile
    if (on.length < 2) return this.end();
    const k = L.leg % on.length; M.order = [...on.slice(k), ...on.slice(0, k)]; const names = M.order.map(i => L.members.find(m => m.id === i).name);
    L.set = { ...x, players: names, legs: 1, ...(x.kind === 'killer' ? { numbers: numbers(names.length) } : x.kind === 'ten' ? { targets: tenNumbers() } : {}) }; L.thrown = []; L.phase = 'play';
  }
  /* ---- who starts: a coin, or nearest the bull ---- */
  toss(me, a, may) {
    const L = this.L, T = L.toss; if (L.phase !== 'toss' || T.how || !may) return false; if (!['coin', 'bull'].includes(a.how)) return false; T.how = a.how;
    if (a.how === 'coin') return this.starts(T.ids[crypto.getRandomValues(new Uint32Array(1))[0] % T.ids.length]);
    for (const i of T.ids) { const lv = this.L.members.find(m => m.id === i)?.level; if (lv !== undefined) T.throws[i] = bullThrow(lv); }
  }
  bull(me, a) {
    const L = this.L, T = L.toss; if (L.phase !== 'toss' || T.how !== 'bull' || T.won || !T.ids.includes(me)) return false; const m = a.mark;
    if (!Array.isArray(m) || m.length !== 2 || !m.every(v => Number.isFinite(v) && Math.abs(v) <= HALF)) throw new No('Mark where your dart landed.'); if (T.throws[me]) return false; T.throws[me] = m.map(v => Math.round(v * 10) / 10); this.nearest();
  }
  nearest() {
    const T = this.L.toss, ids = T.ids; if (!ids.every(i => T.throws[i])) return; const k = nearest(ids.map(i => T.throws[i]));
    if (k < 0) { T.again = T.throws; T.throws = {}; T.round++; for (const i of ids) { const lv = this.L.members.find(m => m.id === i)?.level; if (lv !== undefined) T.throws[i] = bullThrow(lv); } return; } this.starts(ids[k]);
  }
  starts(who) { const L = this.L, M = L.match, on = L.toss.ids, k = L.leg % on.length, at = on.indexOf(who), r = on.map((_, j) => on[(at - k + j + 2 * on.length) % on.length]); L.toss.won = who; M.ids = [...r, ...M.ids.filter(i => !r.includes(i))]; M.tossed = true; L.tossAt = Date.now() + SHOWN; }

  thrown_(me, a) {
    const L = this.L; if (L.phase !== 'play') throw new No('This leg is over.');
    const i = L.match.order.indexOf(me), ten = L.set.kind === 'ten', list = Array.isArray(a.e) ? a.e.slice(0, 3) : [a.e]; if (i < 0) throw new No("You're watching this one.");
    if (a.n !== (ten ? L.thrown.filter(e => e.by === i).length : L.thrown.length)) return; // a double tap, or a phone that's behind: just send it the latest
    for (const e of list) {
      const g = replay(L.set, L.thrown); if (g.winner !== null) break;
      if (!ten && g.turn !== i) { if (e === list[0]) throw new No("It isn't your throw."); break; }
      L.thrown.push(this.fair(g, i, e)); L.undoable = me;
    }
    if (ten) this.keepUp(); this.check();
  }
  fair(g, i, e) { // only what could really have been thrown
    const p = g.players[i], bad = () => { throw new No("That score can't be right."); }; if (!e || typeof e !== 'object') bad();
    if (g.kind === 'killer') return whole(e.p, -1, g.players.length - 1) ? { p: e.p } : bad();
    if (g.kind === 'clock') return whole(e.m, 0, this.L.set.jump && p.at < 21 ? 3 : 1) ? { m: e.m } : bad();
    if (p.done) bad(); const by = g.kind === 'ten' ? { by: i } : {};
    if (e.out === true) { const lo = fewest(p.left); return lo && e.s === p.left && whole(e.d, lo, 3) ? { s: e.s, d: e.d, out: true, ...this.proof(e), ...by } : bad(); }
    return whole(e.s, 0, 180) && !IMPOSSIBLE.includes(e.s) ? { s: e.s, d: 3, ...by } : bad();
  }
  proof(e) { // where the darts of a checkout landed, from the camera or a photo. Some matches insist on it
    const m = e.marks, ok = Array.isArray(m) && m.length >= 1 && m.length <= e.d && m.every(x => Array.isArray(x) && x.length === 2 && x.every(v => Number.isFinite(v) && Math.abs(v) <= HALF)) && fitsOut(m, e.s);
    if (ok) return { ok: 1 }; if (this.L.verify) throw new No(m ? "The darts in the picture don't make that checkout." : 'This match needs a picture of every checkout.'); return {};
  }
  check() { // has that won the leg?
    const L = this.L; if (L.phase !== 'play') return; const g = replay(L.set, L.thrown); if (g.winner === null) { if (g.players.every(p => p.out)) this.toRoom(); return; }
    const won = (g.tied ?? [g.winner]).map(i => L.match.order[i]); for (const w of won) L.members.find(m => m.id === w).points++;
    L.results.push({ kind: L.set.kind, won, decider: !!L.set.decider }); const left = L.match.ids.filter(i => !L.members.find(m => m.id === i)?.gone);
    if (L.leg + 1 >= L.match.legs.length || left.length < 2 || L.fix && won.some(w => L.members.find(m => m.id === w).points >= L.fix.first)) this.end(); else L.phase = 'between';
  }
  end() {
    const L = this.L, in_ = L.members.filter(m => L.match.ids.includes(m.id) && !m.gone); L.phase = 'over'; L.botAt = null;
    const top = Math.max(...in_.map(m => m.points)), best = in_.filter(m => m.points === top).map(m => m.id); L.champs = best; L.level = best.length > 1 && L.mode !== 'ten' ? best : null; // level at the top: a decider can settle it
    if (L.fix && best.length) { L.champs = [best[0]]; L.level = null; L.walk = L.members.some(m => L.match.ids.includes(m.id) && m.gone); L.reportAt = Date.now() + REPORT; } // a few seconds to undo a wrong last score
  }
  async report() { // tells the league who won
    const L = this.L, w = L.members.find(m => m.id === L.champs?.[0]); if (!L.fix || L.reported || !w) return; const legs = k => L.walk && k === w.key ? L.fix.first : L.members.find(m => m.key === k)?.points ?? 0;
    await settle(this.env, L.fix.id, w.key, legs(L.fix.a), legs(L.fix.b), L.walk ? 'walkover' : 'played'); L.reported = true; L.reportAt = L.undoable = null;
  }
  undo(me) { // the last thing you threw, along with any computer turns since
    const L = this.L; if (!['play', 'between', 'over'].includes(L.phase) || !L.thrown?.length || L.undoable !== me) throw new No('Only the last player to throw can undo.');
    const i = L.match.order.indexOf(me), ten = L.set.kind === 'ten', t = [...L.thrown];
    if (ten) { const k = t.findLastIndex(e => e.by === i); if (k < 0) return false; t.splice(k, 1); }
    else { let e, w; do { e = t.pop(); w = replay(L.set, t).turn; if (!e || e.gone !== undefined || w !== i && this.level(w) === undefined) throw new No("That can't be undone now."); } while (w !== i); } // back past the computer's turns, never another player's
    if (L.phase !== 'play') { const r = L.results.pop(); for (const w of r.won) L.members.find(m => m.id === w).points--; L.phase = 'play'; L.champs = L.level = L.reportAt = null; }
    L.thrown = t; const w = ten || !t.length ? -1 : replay(L.set, t.slice(0, -1)).turn; if (w < 0 || w !== i && this.level(w) === undefined) L.undoable = null;
  }

  /* ---- the computer's turns ---- */
  level(i) { return this.L.members.find(m => m.id === this.L.match.order[i])?.level; }
  plan(here) { // when the computer should next throw. It waits if nobody is connected
    const L = this.L; L.botAt = null; if (L.phase !== 'play' || L.set.kind === 'ten' || ![...here].some(Boolean)) return;
    const g = replay(L.set, L.thrown); if (this.level(g.turn) !== undefined) L.botAt = Date.now() + (L.set.kind === '501' ? 3200 : g.dart ? 1300 : 2000);
  }
  keepUp() { // in a random ten everyone plays at once, so the computer goes at the pace of the quickest person, then finishes off
    const L = this.L; for (;;) { const g = replay(L.set, L.thrown); if (g.winner !== null) return;
      const people = g.players.filter((p, i) => this.level(i) === undefined && !p.out), pace = people.every(p => p.done) ? 1e9 : Math.max(...people.map(p => p.visits));
      const i = g.players.findIndex((p, k) => this.level(k) !== undefined && !p.done && !p.out && p.visits < pace); if (i < 0) return;
      L.thrown.push({ ...botMove(g, L.set, i, this.level(i)), by: i }); }
  }
  async wake() { const L = this.L; await this.ctx.storage.setAlarm(L.botAt ?? L.tossAt ?? L.reportAt ?? L.at + IDLE); }
  async alarm() {
    const L = this.L, now = Date.now(); if (!L) return void await this.ctx.storage.deleteAll();
    if (L.botAt && L.phase === 'play') {
      if (now < L.botAt - 50) return void await this.wake();
      const g = replay(L.set, L.thrown), lv = this.level(g.turn); if (lv !== undefined) { L.thrown.push(botMove(g, L.set, g.turn, lv)); this.check(); } return void await this.save();
    }
    if (L.tossAt && L.phase === 'toss') { if (now < L.tossAt - 50) return void await this.wake(); L.tossAt = null; await this.deal(); return void await this.save(); }
    if (L.reportAt && L.phase === 'over') { if (now < L.reportAt - 50) return void await this.wake(); await this.report(); return void await this.save(); }
    if (now - L.at >= IDLE - 1000) { for (const w of this.ctx.getWebSockets()) try { w.send('{"t":"bye"}'); w.close(1000, 'closed'); } catch {} if (L.fix) await roomGone(this.env, L.fix.id); this.L = null; await this.ctx.storage.deleteAll(); return; } // nobody has played for a good while: the room and its scores go
    await this.wake();
  }
  async webSocketClose(ws) { try { ws.close(1000); } catch {} if (this.L && ws.deserializeAttachment()?.m) await this.save(ws); }
  async webSocketError(ws) { if (this.L) await this.save(ws); }
}
