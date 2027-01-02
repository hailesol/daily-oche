// 501, Killer, Around the Clock and a random ten: played around one phone or against the computer, with no account needed.
// The same screens show a live lobby game: there the room decides what happens and this only draws it (see lobby.js).
import { finish, fewest, bed, isDouble, fitsOut } from './rules.js';
import { GAMES, IMPOSSIBLE, replay, throwers, numbers, tenNumbers, nearest } from './games.js';
import { TOP, USUAL, botName, average, botMove, bullThrow } from './bot.js';
import { call, hush, calling, setCalling } from './ref.js';
import { cameras } from './camera.js';
import { tossScreen } from './toss.js';

export function localGames({ $, el, board, litBoard, buzz, ask, share, toast, go, store, myName, view, isPro, openPro, api, site, openFix, photo, mic }) {
  let set = null, thrown = [], g = null, entry = '', note = '', plan = null, lock = null, botT = 0, net = null, tossing = null, tossT = 0, turnKey = '', said = false, lastIn = null; // net: the live lobby this game belongs to
  const isBot = i => set.bots?.[i] !== undefined && set.bots[i] !== null, mineNow = () => net ? net.me >= 0 && (set.kind === 'ten' ? !g.players[net.me].done && !g.players[net.me].out : g.turn === net.me) : !isBot(g.turn), shown = () => set.kind === 'ten' && net && net.me >= 0 ? net.me : g.turn;
  const LINE = ['501', 'ten']; // the two that use the keypad
  const read = (k, or) => { try { return JSON.parse(store.get(k)) ?? or; } catch { return or; } };
  /* ---- games under way. With Pro every one is kept until it's finished. Without it, leaving a game ends it, though a page that reloads itself carries on ---- */
  let gameId = null;
  const kept = () => read('oche-games', []).filter(x => x?.set && x.thrown), put = l => store.set('oche-games', JSON.stringify(l));
  function keep() {
    if (net) return; const going = g.winner === null && thrown.length, me = { id: gameId, set, thrown, at: Date.now() };
    store.set('oche-now', going ? JSON.stringify(me) : 'null'); if (isPro()) put([...(going ? [me] : []), ...kept().filter(x => x.id !== gameId)]); else if (!going) put(kept().filter(x => x.id !== gameId));
  }
  const current = () => isPro() ? kept().map(x => { try { const q = replay(x.set, x.thrown); return q.winner === null ? { ...x, g: q } : null; } catch { return null; } }).filter(Boolean) : [];
  const forget = id => put(kept().filter(x => x.id !== id));
  function resume(x) { if (x.set.bots && !x.set.v) { x.set.bots = x.set.bots.map(b => b === null ? null : [2, 5, 7, 9][b] ?? USUAL); x.set.v = 2; } start(x.set, x.thrown, x.id); }
  function recover() { const x = read('oche-now', null); if (!x?.set || Date.now() - x.at > 432e5) return false; try { if (replay(x.set, x.thrown).winner !== null) return false; } catch { return false; } resume(x); return true; }
  const best = () => read('oche-best', {});
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, and = l => l.length > 2 ? plural(l.length, 'player') : l.join(' v ');

  /* ---- the menu ---- */
  function hub() {
    for (const k of Object.keys(GAMES)) { const b = best()[k]; $('tile-' + k).querySelector('small').textContent = b ? `Your best alone: ${b} darts` : GAMES[k].say; }
    $('tile-ten').classList.toggle('locked', !isPro());
  }
  function say(x) { // one line on how a kept game stands
    const q = x.g, p = q.players[q.turn], k = x.set.kind, who = `${p.name} to throw`;
    return k === '501' ? `${q.players.map(z => z.left).join(' v ')}. ${who}` : k === 'ten' ? `Leg ${Math.min(10, p.each.length + 1)} of 10. ${who}` : k === 'clock' ? `${p.name} needs ${p.at === 21 ? 'the bull' : p.at}` : `${plural(q.players.filter(z => !z.out).length, 'player')} left. ${who}`;
  }
  async function open(kind) {
    if (kind === 'ten' && !isPro()) return openPro('Random ten comes with Pro.');
    const last = read('oche-line2', []), n = GAMES[kind].min, line = last.length >= n ? last.slice(0, GAMES[kind].max) : [{ name: myName() || 'Player 1' }, { level: USUAL }];
    plan = { kind, start: 501, legs: 1, lives: 3, jump: false, ...read('oche-set-' + kind, {}), players: line, numbers: numbers(8) }; nameBots();
    go('setup');
  }

  /* ---- setting one up ---- */
  function slider(level, n, moved, done) { // how good the computer is
    const box = el('div', '', 'skill'), f = el('input'), t = el('p'), show = () => { t.replaceChildren(el('b', `Level ${f.value}`), ` about ${average(+f.value)} a visit`); f.style.setProperty('--p', (f.value - 1) / (TOP - 1)); f.setAttribute('aria-valuetext', `Level ${f.value}, about ${average(+f.value)} a visit`); };
    f.type = 'range'; f.min = 1; f.max = TOP; f.step = 1; f.value = level; f.setAttribute('aria-label', `How good ${n} is`); let was = +level;
    f.oninput = () => { if (+f.value !== was) { was = +f.value; buzz(8); } show(); moved?.(+f.value); }; f.onchange = () => done?.(+f.value); show(); box.append(t, f); return box;
  }
  const choice = (label, key, options) => {
    const box = el('div', '', 'pick'), row = el('div'); box.append(el('p', label), row); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    for (const [v, t] of options) { const b = el('button', t); b.type = 'button'; b.setAttribute('aria-pressed', plan[key] === v); b.onclick = () => { plan[key] = v; buzz(8); drawSetup(); }; row.append(b); }
    return box;
  };
  function nameBots() { const used = []; for (const p of plan.players) if (p.level !== undefined) { const b = botName(p.level); let n = 1; while (used.includes(n > 1 ? `${b} ${n}` : b)) n++; p.name = n > 1 ? `${b} ${n}` : b; used.push(p.name); } }
  function drawSetup() {
    if (!plan) return go('games');
    const G = GAMES[plan.kind]; $('setName').textContent = G.name; $('setSay').textContent = G.say;
    $('setPlayers').replaceChildren(...plan.players.map((pl, i) => {
      const n = pl.name, li = el('li'), bot = pl.level !== undefined, f = el(bot ? 'span' : 'input', bot ? n : ''); if (!bot) f.value = n; else f.className = 'botname'; f.maxLength = 14; f.setAttribute('aria-label', `Player ${i + 1}`); f.autocomplete = 'off'; f.enterKeyHint = 'done';
      if (!bot) { f.oninput = () => pl.name = f.value; f.onfocus = () => f.select(); f.onkeydown = e => { if (e.key === 'Enter') f.blur(); }; }
      li.append(el('b', i + 1), f);
      if (bot) { li.className = 'bot'; li.append(slider(pl.level, n, v => { pl.level = v; nameBots(); f.textContent = pl.name; }, () => drawSetup())); }
      if (plan.kind === 'killer') { const d = el('button', 'D' + plan.numbers[i], 'num'); d.type = 'button'; d.setAttribute('aria-label', `${n} has double ${plan.numbers[i]}. Change it.`); d.onclick = () => { const free = numbers(20).find(x => !plan.numbers.slice(0, plan.players.length).includes(x)); plan.numbers[i] = free; buzz(8); drawSetup(); }; li.append(d); }
      if (plan.players.length > G.min) { const x = el('button', '', 'off'); x.type = 'button'; x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.setAttribute('aria-label', `Remove ${n}`); x.onclick = () => { plan.players.splice(i, 1); plan.numbers.push(...plan.numbers.splice(i, 1)); buzz(8); drawSetup(); }; li.append(x); }
      return li;
    }));
    $('setAdd').hidden = $('setBot').hidden = plan.players.length >= G.max;
    $('setOptions').replaceChildren(...{
      501: [choice('Start from', 'start', [[301, '301'], [501, '501'], [701, '701']]), choice('First to', 'legs', [[1, '1 leg'], [2, '2'], [3, '3'], [5, '5']])],
      killer: [choice('Lives each', 'lives', [[3, '3'], [5, '5'], [7, '7']])],
      ten: [],
      clock: [choice('Doubles and trebles', 'jump', [[false, 'Count as one'], [true, 'Jump ahead']])],
    }[plan.kind]);
    $('setCam').setAttribute('aria-checked', store.get('oche-cam') === '1');
    $('setNote').textContent = { 501: 'Key in your three-dart total after each visit. The referee does the rest.', ten: 'Ten new starting numbers, easy to hard, the same for everyone playing. Take turns, a visit each.', killer: 'Tap a double to swap it. Hit your own double once you are a killer and you lose a life.', clock: plan.jump ? 'A double moves you on two numbers, a treble three.' : 'Any part of the number counts.' }[plan.kind];
  }
  $('setCam').onclick = () => { store.set('oche-cam', store.get('oche-cam') === '1' ? '0' : '1'); buzz(8); drawSetup(); };
  $('setAdd').onclick = () => { plan.players.push({ name: 'Player ' + (plan.players.length + 1) }); buzz(8); drawSetup(); };
  $('setBot').onclick = () => { plan.players.push({ level: USUAL }); nameBots(); buzz(8); drawSetup(); };
  $('setForm').onsubmit = e => {
    e.preventDefault(); const names = plan.players.map((p, i) => p.name.trim() || 'Player ' + (i + 1)), bots = plan.players.map(p => p.level ?? null);
    if (bots.every(b => b !== null)) return toast('Add at least one person.');
    if (new Set(names.map(n => n.toLowerCase())).size < names.length) return toast('Give everyone a different name.');
    store.set('oche-line2', JSON.stringify(plan.players.map((p, i) => p.level !== undefined ? { level: p.level } : { name: names[i] }))); const { start: s, legs, lives, jump, kind } = plan; store.set('oche-set-' + kind, JSON.stringify({ start: s, legs, lives, jump }));
    begin({ v: 2, kind, players: names, bots, ...(kind === 'ten' ? { targets: tenNumbers() } : {}), start: s, legs, lives, jump, numbers: plan.numbers.slice(0, names.length) });
  };

  /* ---- playing ---- */
  async function awake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view() === 'local') awake(); });
  function start(s, t, id) { net = lastIn = null; gameId = id ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 6); clearTimeout(botT); set = s; thrown = t; g = replay(set, thrown); entry = note = ''; go('local'); awake(); buzz(30); if (!t.length) call('on'); botSoon(1800); }
  const offer = () => { if (store.get('oche-cam') === '1' && !cam.on() && !document.querySelector('dialog[open]')) cam.ask(); };
  function begin(s) { // a new game. 501 between two or more starts with the coin or the bull
    if (s.kind !== '501' || s.players.length < 2) { start(s, []); return offer(); }
    net = null; clearTimeout(botT); set = g = null; thrown = []; tossing = { id: Date.now(), s, how: null, throws: s.players.map(() => null), won: null, round: 1 }; go('local'); awake(); offer();
  }
  function toss(how) { const t = tossing; if (!t || t.how) return; t.how = how; if (how === 'coin') { t.won = crypto.getRandomValues(new Uint32Array(1))[0] % t.throws.length; first(); } draw(); nextBull(); }
  function first() { const t = tossing, turn = l => l && [...l.slice(t.won), ...l.slice(0, t.won)]; clearTimeout(tossT); tossT = setTimeout(() => { if (tossing !== t) return; tossing = null; tosses.off(); start({ ...t.s, players: turn(t.s.players), bots: turn(t.s.bots) }, []); }, t.how === 'coin' ? 4000 : 3000); }
  function nextBull() { const t = tossing; if (t?.how !== 'bull' || t.won !== null) return; const i = t.throws.indexOf(null), lv = t.s.bots?.[i] ?? null; if (i >= 0 && lv !== null) { clearTimeout(tossT); tossT = setTimeout(() => { if (tossing === t) bullAt(bullThrow(lv), i); }, 1500); } }
  function bullAt(m, i) { const t = tossing; if (!t || t.how !== 'bull' || t.won !== null || i < 0 || t.throws[i]) return; t.throws[i] = m; buzz(20);
    if (!t.throws.includes(null)) { const k = nearest(t.throws); if (k < 0) { t.level = true; clearTimeout(tossT); tossT = setTimeout(() => { if (tossing !== t) return; t.level = false; t.again = true; t.round++; t.throws = t.throws.map(() => null); draw(); nextBull(); }, 2200); } else { t.won = k; first(); } } draw(); nextBull(); }
  function liveToss(L, me, link) { const fresh = !net || net.phase !== 'toss'; if (!net) setTimeout(offer, 400); clearTimeout(botT); net = { ...link, me, leg: L.leg, phase: L.phase, L }; set = g = null; thrown = []; const T = L.toss, name = i => L.members.find(m => m.id === i)?.name ?? '';
    tossing = { id: L.leg + L.code, live: true, how: T.how, round: T.round, again: !!T.again && T.won === null, won: T.won ? T.ids.indexOf(T.won) : null, throws: T.ids.map(i => T.throws[i] ?? null), names: T.ids.map(name), mine: T.ids.indexOf(link.id) }; if (fresh) { awake(); buzz(30); } if (view() === 'local') draw(); }
  const tosses = tossScreen({ $, el, board, buzz });
  function drawToss() {
    const t = tossing, names = t.names ?? t.s.players, can = t.how !== 'bull' || t.won !== null ? -1 : t.live ? t.mine >= 0 && !t.throws[t.mine] ? t.mine : -1 : (i => i >= 0 && (t.s.bots?.[i] ?? null) === null ? i : -1)(t.throws.indexOf(null));
    $('toss').hidden = false; $('locPlay').hidden = $('won').hidden = true; $('locTitle').textContent = 'Who starts?'; $('locUndo').hidden = true; refIcon();
    tosses.draw({ ...t, names, can, me: t.live ? t.mine : -1, eye: cam.on(), may: !t.live || net.may, chooser: t.live ? net.chooser : '', pick: how => t.live ? net.toss(how) : toss(how), mark: m => t.live ? net.bull(m) : bullAt(m, can) }); t.can = can; turned();
  }
  function turned() { const k = tossing ? ['t', tossing.how, tossing.can, tossing.round, tossing.won].join() : g ? [net?.leg, net?.phase, thrown.length, g.turn, g.winner].join() : ''; if (k !== turnKey) { turnKey = k; cam.turn(); } }

  /* ---- what a camera's darts mean in each game ---- */
  const cam = cameras({ $, el, call: api, share, toast, buzz, say: call, site, openFix, quiet: () => mic.stop(), game: {
    mode: () => tossing ? tossing.how === 'bull' && tossing.can >= 0 ? 'each' : null : !g || g.winner !== null || net && net.phase !== 'play' || !mineNow() ? null : 'visit',
    tossing: () => !!tossing, over: () => !tossing && (!g || g.winner !== null), dart: m => tossing?.live ? net.bull(m) : bullAt(m, tossing?.can ?? -1),
    waiting: () => tossing ? tossing.how ? 'Hold on…' : 'First, who starts?' : !g || g.winner !== null ? 'That leg is over.' : !net && isBot(g.turn) ? 'The computer is throwing.' : `Waiting for ${g.players[g.turn].name}.`,
    screen() { if (tossing) return { top: 'Who starts?', big: '' }; if (!g) return { top: '', big: '' }; if (g.winner !== null) return { top: g.players[g.winner].name.slice(0, 20), big: 'Won' }; const p = g.players[shown()]; return { top: p.name.slice(0, 20), big: LINE.includes(set.kind) ? String(p.left) : set.kind === 'killer' ? 'D' + p.number : p.at === 21 ? 'Bull' : String(p.at) }; },
    read(d, off, loose) {
      const n = d.length + off;
      if (LINE.includes(set.kind)) { const v = total(d, off, loose), way = v.rest > 1 && n < 3 ? finish(v.rest) : null;
        if (v.hit) return { now: true, msg: `${v.s} checkout?` }; if (v.rest < 2) return { full: true, msg: 'Bust.', call: 'bust' };
        return n >= 3 ? { full: true, msg: `${v.s} scored, ${v.rest} left.`, call: String(v.s) } : { msg: `${v.s} so far, ${v.rest} left.${way && way.length <= 3 - n ? ` ${way.map(b => b[0] === 'S' ? b.slice(1) : b).join(', ')} to finish.` : ''}` }; }
      const { q, full, last } = run(d, off, loose, false), me = g.players[g.turn], now = q.players[g.turn];
      if (set.kind === 'clock') return q.winner !== null ? { now: true, msg: 'The bull?' } : { full, msg: now.at > me.at ? now.at === 21 ? 'Just the bull left.' : `On to ${now.at}.` : `Still on ${me.at === 21 ? 'the bull' : me.at}.` };
      const h = g.players[last]; return { now: q.winner !== null, full, msg: q.winner !== null ? 'Last one standing?' : !h ? 'No damage.' : h === me && !me.killer ? `Double ${me.number}. ${me.name} is a killer.` : now.killer ? `${h === me ? `${me.name}'s own double! That` : `${h.name}`} ${h === me ? 'costs a life' : q.players[last].out ? 'is out' : 'loses a life'}.` : 'No damage.' };
    },
    commit(d, off, loose, already) { if (!g || !mineNow()) return false; lastIn = { leg: net?.leg, by: g.turn, from: count() }; said = already;
      if (LINE.includes(set.kind)) { const v = total(d, off, loose), ok = add(v.hit ? { s: v.s, d: Math.min(3, d.length + off), out: true, marks: d } : { s: v.s, d: 3 }); if (!ok) said = false; return ok; }
      return add(run(d, off, loose, true).list); },
    async undo() { if (!lastIn || lastIn.leg !== net?.leg || count() <= lastIn.from) return false; const from = lastIn.from;
      if (!net) { thrown = thrown.slice(0, from); g = replay(set, thrown); clearTimeout(botT); keep(); hush(); note = 'Taken back.'; draw(); return !isBot(g.turn); }
      hush(); for (let i = count(); i > from; i--) { net.undo(); const t = Date.now(); while (count() >= i && Date.now() - t < 2500) await new Promise(r => setTimeout(r, 60)); if (count() >= i) return false; } return mineNow(); },
  } });
  const count = () => net && set?.kind === 'ten' ? thrown.filter(x => x.by === net.me).length : thrown.length;
  function total(d, off, loose) { const s = d.reduce((a, m) => a + bed(...m)[1], 0), left = g.players[shown()].left, n = d.length + off, lo = fewest(s); return { s, rest: left - s, hit: s === left && lo > 0 && n >= lo && (loose ? d.some(isDouble) && fitsOut(d, s) : d.length > 0 && isDouble(d.at(-1))) }; }
  function run(d, off, loose, fill) { // plays the darts out one at a time, as Killer and the clock need
    const num = m => { const b = bed(...m)[0]; return b === 'Bull' || b === '25' ? 21 : +b.replace(/^[DT]/, '') || 99; }, me = g.turn, mult = m => ({ D: 2, T: 3 })[bed(...m)[0][0]] ?? 1; let q = g, last = -1; const list = [], own = g.players[me].number, room = 3 - g.dart;
    const darts = loose ? [...d].sort((a, b) => set.kind === 'clock' ? num(a) - num(b) : (num(b) === own) - (num(a) === own)) : d;
    const put = e => { if (q.turn !== me || q.winner !== null || list.length >= room) return false; list.push(e); q = replay(set, [...thrown, ...list]); return true; };
    for (const m of darts) { if (set.kind === 'clock') { const at = q.players[me].at; put({ m: num(m) === at ? set.jump && at < 21 ? mult(m) : 1 : 0 }); } else { const p = isDouble(m) && num(m) < 21 ? q.players.findIndex(x => x.number === num(m) && !x.out) : -1; if (put({ p })) last = p; } }
    for (let i = 0; i < off; i++) put(set.kind === 'clock' ? { m: 0 } : { p: -1 }); const full = q.turn !== me || q.winner !== null || list.length >= room; if (fill) while (put(set.kind === 'clock' ? { m: 0 } : { p: -1 })); return { list, q, full, last };
  }
  async function leave() {
    if (net) return net.leave(); if (tossing) { cam.stop(); mic.stop(); clearTimeout(tossT); tossing = null; tosses.off(); lock?.release?.(); lock = null; return go('games'); }
    const going = g && g.winner === null && thrown.length;
    if (going && !isPro() && !await ask("End this game? You won't be able to come back to it. With Pro, it waits in Current games.", 'End game', 'Keep playing')) return;
    clearTimeout(botT); cam.stop(); mic.stop(); lock?.release?.(); lock = null; hush(); store.set('oche-now', 'null'); if (going && isPro()) toast('Kept in Current games'); go('games');
  }
  function botSoon(wait) { // the computer takes its turn after a breath, so you can follow it
    clearTimeout(botT); if (net || !g || g.winner !== null || !isBot(g.turn)) return;
    botT = setTimeout(() => { if (net || view() !== 'local' || g.winner !== null || !isBot(g.turn)) return; if (document.querySelector('dialog[open]')) return botSoon(800); add(botMove(g, set, g.turn, set.bots[g.turn])); }, wait ?? (LINE.includes(set.kind) ? 3200 : g.dart ? 1200 : 1900)); }
  const plain = m => m.map(x => x === 'Miss' ? 'miss' : x).join(', ');
  function tell(e, before) { // one line about the last thing thrown
    if (e.gone !== undefined) return `${before.players[e.gone].name} has left. Play on.`;
    const who = e.by ?? before.turn, was = before.players[who], now = g.players[who];
    if (LINE.includes(set.kind)) { const how = e.m ? ` (${plain(e.m)})` : '';
      if (e.out) return set.kind === 'ten' ? `${was.name} checks out ${was.left} in ${plural(was.legDarts + e.d, 'dart')}${how}.` : g.winner === null ? `${was.name} takes leg ${before.leg} in ${plural(was.legDarts + e.d, 'dart')}.` : '';
      return `${was.name}: ${now.last === 'Bust' ? 'bust, stays on ' + was.left : e.s ? `${e.s} scored, ${was.left - e.s} left` : 'no score'}${how}.`; }
    return '';
  }
  const unsaid = c => { const was = said; said = false; return was && /^(\d+|bust)$/.test(c[0]) ? c.slice(1) : c; }; // the camera may have called this score already
  function add(e) {
    const list = Array.isArray(e) ? e : [e];
    if (net) { if (!mineNow()) return false; buzz(8); entry = ''; const ok = net.send(list, count()); draw(); return ok; }
    const before = g, calls = []; for (const x of list) { const { marks, ...y } = x; thrown.push(y); g = replay(set, thrown); calls.push(...g.calls); } e = list.at(-1); keep(); entry = ''; note = tell(e, before);
    call(unsaid(calls));
    if (LINE.includes(set.kind)) { if (e.out) buzz([40, 60, 90]); } else if (e.p >= 0 || e.m) buzz(30); else buzz(8);
    if (g.winner !== null) { buzz([40, 60, 90]); if (set.players.length === 1 && (set.kind === 'clock' && !set.jump || set.kind === '501' && set.start === 501)) { const d = set.kind === '501' ? g.players[0].best : g.players[0].darts, b = best(); if (!(b[set.kind] <= d)) { b[set.kind] = d; store.set('oche-best', JSON.stringify(b)); } } }
    draw(); botSoon(); return true;
  }
  function undo() { // your last dart or visit, and anything the computer has done since
    if (net) { buzz(15); hush(); return net.undo(); } if (!thrown.length) return;
    const by = throwers(set, thrown); let n = thrown.length; do n--; while (n > 0 && isBot(by[n])); thrown = thrown.slice(0, n); g = replay(set, thrown); keep(); hush(); buzz(15); note = 'Taken back.'; entry = ''; draw(); botSoon(); }
  function remote(L, me, link) { // the latest from a live lobby
    if (tossing) { tossing = null; tosses.off(); } if (!net) setTimeout(offer, 400);
    const fresh = !net || set?.players.join() !== L.set.players.join() || set.kind !== L.set.kind || net.leg !== L.leg, old = fresh ? 0 : thrown.length, more = L.thrown.length > old, moved = L.thrown.length !== old || fresh;
    clearTimeout(botT); net = { ...link, me, leg: L.leg, phase: L.phase, L }; set = L.set; thrown = L.thrown; g = replay(set, thrown);
    if (fresh) { entry = ''; note = ''; awake(); buzz(30); if (!thrown.length) call('on'); }
    if (moved && !more && !fresh) { note = 'Taken back.'; hush(); }
    if (more || fresh && thrown.length) {
      let k = thrown.length - 1; if (set.kind === 'ten' && me >= 0) for (let i = k; i >= old; i--) if (thrown[i].by === me) { k = i; break; } // everyone throws at once, so yours is the one to talk about
      const e = thrown[k], was = replay(set, thrown.slice(0, k)), mineHere = e.by === me, words = k === thrown.length - 1 ? g.calls : replay(set, thrown.slice(0, k + 1)).calls; note = tell(e, was);
      if (!fresh) { if (g.winner !== null) call(g.calls); else if (set.kind !== 'ten' || mineHere || e.gone !== undefined) call(mineHere ? unsaid(words) : words); }
      if (e.out && (set.kind !== 'ten' || mineHere) || g.winner !== null) buzz([40, 60, 90]); else if (g.turn === me && was.turn !== me && set.kind !== 'ten') buzz(40);
    }
    if (view() === 'local') draw();
  }
  $('locMic').onclick = () => { if (cam.on()) { cam.stop(); draw(); } buzz(8); mic.toggle(); };
  function voice(w, text) { // something said out loud. True once it's been used
    if (view() !== 'local' || tossing || !g) return false; const open = document.querySelector('dialog[open]');
    if (open) { if (open !== $('out')) return false; const b = w.t === 'bust' ? 'bust' : w.t === 'score' && [1, 2, 3].includes(w.n) ? String(w.n) : null, el = b && [...open.querySelectorAll('button')].find(x => (b === 'bust' ? x.id === 'outBust' : x.dataset.n === b)); if (!el || el.disabled) return false; el.click(); return true; }
    if (w.t === 'undo') { if ($('locUndo').disabled && g.winner === null) return false; undo(); return true; }
    if (g.winner !== null || net && net.phase !== 'play' || !mineNow()) return false; const me = g.players[shown()];
    if (LINE.includes(set.kind)) {
      if (w.t === 'bust') return add({ s: me.left, d: 3 }); if (w.t === 'out') { if (!fewest(me.left)) return false; out(); return true; } if (w.t !== 'score') return false;
      if (w.n === me.left && w.darts && fewest(w.n) && !net?.L.verify) { const last = w.darts.at(-1); return add(last[0] === 2 || last[1] === 50 ? { s: w.n, d: w.darts.length, out: true } : { s: w.n, d: 3 }); }
      entry = String(w.n); enter(); return true;
    }
    const room = 3 - g.dart;
    if (set.kind === 'killer') { if (w.t === 'end') { $('k-end').click(); return true; } if (w.t !== 'score') return false; const hits = (w.darts || [[2, w.n]]).slice(0, room).map(([m, n]) => ({ p: m === 2 ? g.players.findIndex(x => x.number === n && !x.out) : -1 })); return !w.darts && hits[0].p < 0 && w.n ? false : addEach(hits); }
    if (w.t !== 'score') return false; const at = me.at === 21 ? 25 : me.at; if (w.darts) return addEach(w.darts.slice(0, room), ([m, n]) => ({ m: n === at || me.at === 21 && n === 50 ? set.jump && me.at < 21 ? m : 1 : 0 })); if (w.n !== at) return false; return add({ m: 1 });
  }
  function addEach(l, as = x => x) { const who = g.turn; for (const x of l) { if (g.turn !== who || g.winner !== null) break; const e = as(x); if (net) return add(l.map(as)); if (!add(e)) return false; } return true; }
  $('locUndo').onclick = undo; $('locBack').onclick = leave; $('wonUndo').onclick = undo;
  $('locRef').onclick = () => { setCalling(!calling()); refIcon(); toast(calling() ? 'Referee on' : 'Referee off', 1500); };
  function refIcon() { $('locRef').setAttribute('aria-pressed', calling()); }

  const pips = (n, of) => { const s = el('span', '', 'pips'); s.setAttribute('aria-label', plural(n, 'life').replace('lifes', 'lives')); for (let i = 0; i < of; i++) s.append(el('i', '', i < n ? 'in' : '')); return s; };
  const thrownDots = () => { const s = el('span', '', 'dots'); s.setAttribute('aria-label', `Dart ${g.dart + 1} of 3`); for (let i = 0; i < 3; i++) s.append(el('i', '', i < g.dart ? 'in' : i === g.dart ? 'now' : '')); return s; };
  const avg = p => p.darts ? (p.scored / p.darts * 3).toFixed(1) : '–';

  function draw() {
    if (tossing) return drawToss(); $('toss').hidden = true; $('locUndo').hidden = false; if (!g) return go('games'); turned();
    const over = g.winner !== null, me = g.players[g.turn]; refIcon();
    const mine = mineNow(); $('locPlay').classList.toggle('wait', !mine); for (const k of ['x-pad', 'k-foot', 'c-foot']) $(k).inert = !mine; $('locBack').setAttribute('aria-label', net ? 'Leave the match' : 'Back to games');
    $('locTitle').textContent = net && net.L.legs.length > 1 ? `${set.kind === '501' ? set.start : GAMES[set.kind].name}, leg ${net.leg + 1}${net.L.fix ? '' : ` of ${net.L.legs.length}`}` : set.kind === 'ten' ? 'Random ten' : set.kind === '501' ? set.legs > 1 ? `${set.start}, leg ${g.leg}` : String(set.start) : GAMES[set.kind].name; $('locUndo').disabled = net ? net.me < 0 || net.L.undoable !== net.L.order[net.me] : !throwers(set, thrown).some(i => i >= 0 && !isBot(i));
    $('locPlay').hidden = over; $('won').hidden = !over; $('locPlay').dataset.kind = set.kind; if (over) return drawWon();
    for (const k of ['501', 'killer', 'clock']) $('p-' + k).hidden = k !== (set.kind === 'ten' ? '501' : set.kind);
    if (LINE.includes(set.kind)) { const ten = set.kind === 'ten', at = shown(), me = g.players[at];
      $('x-scores').dataset.n = Math.min(3, g.players.length);
      $('x-scores').replaceChildren(...g.players.map((p, i) => { const li = el('li', '', (i === at ? 'now' : '') + (p.out ? ' gone' : '')), top = el('p'); top.append(el('span', p.name)); if (ten) top.append(el('b', `${p.each.length}/10`)); else if (set.legs > 1) top.append(el('b', p.legs)); li.append(top, el('strong', p.out ? 'Left' : ten && p.done ? 'Done' : p.left), el('small', ten ? plural(p.darts, 'dart') : `Avg ${avg(p)}`)); return li; }));
      $('x-scores').querySelector('.now')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const way = finish(me.left), key = me.left + '/' + at; if ($('x-board').dataset.k !== key) { $('x-board').dataset.k = key; $('x-board').innerHTML = way ? litBoard(way) : board([]); }
      $('x-who').textContent = ten ? `${net ? 'Leg' : me.name + ', leg'} ${Math.min(10, me.each.length + 1)} of 10` : net && g.turn === net.me ? 'Your throw' : `${me.name} to throw`; $('x-left').textContent = ten && me.done ? me.darts : me.left; $('x-way').replaceChildren(...(way || []).map(b => el('li', b[0] === 'S' ? b.slice(1) : b)));
      $('x-msg').textContent = ten && me.done ? `All ten done in ${me.darts} darts. Waiting for the others.` : note || (me.darts ? `${me.legDarts} darts in this leg.` : mine ? 'Key in your three-dart total.' : `Waiting for ${me.name}.`); $('x-entry').textContent = entry; $('x-out').hidden = !way; $('x-out').textContent = `Checked out ${me.left}`;
    }
    if (set.kind === 'killer') {
      $('k-who').textContent = net && mine ? 'You' : me.name; $('k-dots').replaceChildren(thrownDots());
      $('k-say').textContent = net && mine ? me.killer ? 'are a killer. Tap anyone whose double you hit.' : `need double ${me.number} to become a killer.` : me.killer ? mine ? 'is a killer. Tap anyone whose double you hit.' : 'is a killer.' : `needs double ${me.number} to become a killer.`;
      $('k-rows').replaceChildren(...g.players.map((p, i) => {
        const b = el('button', '', [i === g.turn ? 'now' : '', p.killer ? 'armed' : '', p.out ? 'gone' : ''].join(' ')); b.type = 'button'; b.disabled = !mine || cam.on() || p.out || !me.killer && p !== me;
        const mid = el('span', p.name, 'nm'); mid.append(el('small', p.out ? 'Out' : p.killer ? 'Killer' : 'Not a killer yet')); b.append(el('b', 'D' + p.number), mid, pips(p.lives, set.lives)); b.onclick = () => add({ p: i }); return b;
      }));
    }
    if (set.kind === 'clock') {
      const n = me.at, bull = n === 21; $('c-who').textContent = net && mine ? 'You' : me.name; $('c-num').textContent = bull ? 'Bull' : n; $('c-num').classList.toggle('bull', bull); $('c-dots').replaceChildren(thrownDots());
      const key = String(n); if ($('c-board').dataset.k !== key) { $('c-board').dataset.k = key; $('c-board').innerHTML = litBoard(bull ? ['25', 'Bull'] : ['S' + n, 'D' + n, 'T' + n], false); }
      $('c-rows').hidden = g.players.length < 2; $('c-rows').replaceChildren(...g.players.map((p, i) => { const li = el('li', '', i === g.turn ? 'now' : ''), bar = el('i'); bar.style.setProperty('--p', (p.at - 1) / 21); li.append(el('span', p.name), bar, el('b', p.at === 21 ? 'Bull' : p.at)); return li; }));
      const more = set.jump && !bull; $('c-more').hidden = !more; $('c-hit').textContent = bull ? 'Hit the bull' : more ? `Single ${n}` : `Hit ${n}`; $('c-tot').textContent = plural(me.darts, 'dart') + ' so far';
    }
  }
  function drawWon() {
    $('wonNet').hidden = !net; for (const k of ['wonAgain', 'wonMenu', 'wonShare']) $(k).hidden = !!net; $('wonUndo').hidden = net ? net.me < 0 || net.L.undoable !== net.L.order[net.me] : false;
    if (net) return net.standings(g, set);
    const w = g.players[g.winner], solo = g.players.length === 1, k = set.kind, d = k === '501' ? solo && set.legs === 1 ? w.darts : w.best : w.darts;
    if (k === 'ten') { $('wonTop').textContent = solo ? 'All ten checked out' : g.tied?.length > 1 ? 'Dead level' : 'Game shot, and the match!'; $('wonName').textContent = solo ? plural(w.darts, 'dart') : g.tied?.length > 1 ? 'A draw' : w.name; $('wonName').classList.toggle('long', $('wonName').textContent.length > 7); $('wonSub').textContent = solo ? `${(w.darts / 10).toFixed(1)} a leg` : `All ten in ${w.darts} darts`; $('wonRows').hidden = solo; $('wonRows').replaceChildren(...[...g.players].sort((a, b) => a.darts - b.darts).map(p => { const li = el('li'); li.append(el('span', p.name), el('b', plural(p.darts, 'dart'))); return li; })); return; }
    $('wonTop').textContent = solo ? 'Game shot!' : k === 'killer' ? 'Last one standing' : 'Game shot, and the match!'; $('wonName').textContent = solo ? plural(d, 'dart') : w.name; $('wonName').classList.toggle('long', $('wonName').textContent.length > 7);
    $('wonSub').textContent = k === '501' ? `${solo ? '' : set.legs > 1 ? `${w.legs} ${w.legs === 1 ? 'leg' : 'legs'}, ` : ''}average ${avg(w)}, best visit ${w.high}` : k === 'killer' ? `${plural(w.lives, 'life').replace('lifes', 'lives')} left, ${plural(w.darts, 'dart')} thrown` : solo ? `${Math.round(100 * w.hits / w.darts)}% of them hit` : `Round the board in ${plural(w.darts, 'dart')}`;
    const rows = g.players.map((p, i) => ({ p, i })).sort((a, b) => (b.i === g.winner) - (a.i === g.winner) || (k === '501' ? b.p.legs - a.p.legs || a.p.left - b.p.left : k === 'clock' ? b.p.at - a.p.at : 0));
    $('wonRows').hidden = solo; $('wonRows').replaceChildren(...rows.map(({ p }) => { const li = el('li'); li.append(el('span', p.name), el('b', k === '501' ? set.legs > 1 ? plural(p.legs, 'leg') : p.left ? `${p.left} left` : 'Won' : k === 'clock' ? p.at > 21 ? 'Home' : p.at === 21 ? 'Needed the bull' : `Reached ${p.at}` : p.out ? 'Out' : 'Won')); if (k === '501') li.append(el('small', `Avg ${avg(p)}`)); return li; }));
  }
  $('wonAgain').onclick = () => { const s = { ...set }; if (s.kind === 'killer') s.numbers = numbers(s.players.length); if (s.kind === 'ten') s.targets = tenNumbers(); if (s.players.length > 1 && s.kind !== '501') { s.players = [...s.players.slice(1), s.players[0]]; if (s.bots) s.bots = [...s.bots.slice(1), s.bots[0]]; } begin(s); }; // the order moves round, so somebody else throws first
  $('wonMenu').onclick = leave;
  $('wonShare').onclick = () => { const w = g.players[g.winner]; share(`${GAMES[set.kind].name} on The Oche: ${g.players.length > 1 ? `${w.name} won` : 'done'}${set.kind === '501' ? `, averaging ${avg(w)}` : ` in ${w.darts} darts`}.`, null); };

  /* 501's keypad */
  function press(k) {
    if (view() !== 'local' || !g || g.winner !== null || !LINE.includes(set.kind) || !mineNow()) return false; note = '';
    if (k === 'Enter') { enter(); return true; }
    if (k === 'Backspace') entry = entry.slice(0, -1); else if (entry.length < 3) entry = entry === '0' ? k : entry + k;
    draw(); return true;
  }
  function enter() {
    const n = +entry, me = g.players[shown()];
    if (entry === '') { note = 'Key in your three-dart total first.'; return draw(); }
    if (n > 180 || IMPOSSIBLE.includes(n)) { entry = ''; note = `${n} can't be scored with three darts.`; draw(); buzz(60); return; }
    if (n === me.left && fewest(n)) return out(); add({ s: n, d: 3 });
  }
  async function out() { // how many darts the finish took
    const me = g.players[shown()], n = me.left, lo = fewest(n); if (!lo || !mineNow()) return;
    if (net?.L.verify) { const v = await photo(n); if (!g || !mineNow()) return; if (v === 'bust') add({ s: n, d: 3 }); else if (v) add({ s: n, d: v.used, out: true, marks: v.marks }); else { entry = ''; draw(); } return; }
    $('outHead').textContent = `${n} checkout!`; $('outSay').textContent = `How many darts did ${net ? 'you' : me.name} use?`; for (const b of $('outDarts').children) b.disabled = +b.dataset.n < lo; $('out').returnValue = ''; $('out').showModal();
    const v = await new Promise(ok => $('out').addEventListener('close', () => ok($('out').returnValue), { once: true }));
    if (v === 'bust') add({ s: n, d: 3 }); else if (+v) add({ s: n, d: +v, out: true }); else { entry = ''; draw(); }
  }
  $('x-keys').onclick = e => { const b = e.target.closest('button'); if (b) { buzz(8); press(b.dataset.k); } };
  $('x-out').onclick = out; $('outDarts').onclick = e => { if (e.target.dataset.n) $('out').close(e.target.dataset.n); }; $('outBust').onclick = () => $('out').close('bust'); $('outBack').onclick = () => $('out').close('');
  $('k-miss').onclick = () => add({ p: -1 }); $('k-end').onclick = () => { if (net) return add(Array.from({ length: 3 - g.dart }, () => ({ p: -1 }))); const t = g.turn, d = 3 - g.dart; for (let i = 0; i < d && g.turn === t; i++) { thrown.push({ p: -1 }); g = replay(set, thrown); } keep(); buzz(15); draw(); botSoon(); };
  $('c-miss').onclick = () => add({ m: 0 }); $('c-hit').onclick = () => add({ m: 1 }); $('c-dbl').onclick = () => add({ m: 2 }); $('c-tre').onclick = () => add({ m: 3 });
  for (const k of Object.keys(GAMES)) $('tile-' + k).onclick = () => { buzz(8); open(k); };
  return { hub, draw, drawSetup, press, leave, remote, recover, resume, current, forget, say, slider, title: x => x.kind === '501' ? String(x.start) : GAMES[x.kind].name, and, refused: () => { said = false; cam.refused(); }, toss: liveToss, camOn: () => store.get('oche-cam') === '1', setCam: v => store.set('oche-cam', v ? '1' : '0'), voice, off: () => { cam.stop(); mic.stop(); clearTimeout(tossT); tossing = null; tosses.off(); net = null; set = g = null; thrown = []; clearTimeout(botT); lock?.release?.(); lock = null; } };
}
