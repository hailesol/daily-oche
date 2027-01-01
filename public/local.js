// 501, Killer and Around the Clock: played around one phone, kept on that phone, no account needed.
import { finish, fewest } from './rules.js';
import { GAMES, IMPOSSIBLE, replay, numbers } from './games.js';
import { call, hush, calling, setCalling } from './ref.js';

export function localGames({ $, el, board, litBoard, buzz, ask, share, toast, go, store, myName, view }) {
  let set = null, thrown = [], g = null, entry = '', note = '', plan = null, lock = null;
  const read = (k, or) => { try { return JSON.parse(store.get(k)) ?? or; } catch { return or; } };
  const keep = () => store.set('oche-game-' + set.kind, g.winner === null && thrown.length ? JSON.stringify({ set, thrown }) : 'null');
  const saved = kind => { const s = read('oche-game-' + kind, null); try { return s && replay(s.set, s.thrown).winner === null ? s : null; } catch { return null; } };
  const best = () => read('oche-best', {});
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, and = l => l.length > 2 ? plural(l.length, 'player') : l.join(' v ');

  /* ---- the menu ---- */
  function hub() {
    for (const k of Object.keys(GAMES)) {
      const s = saved(k), b = best()[k], t = $('tile-' + k);
      t.querySelector('small').textContent = s ? `Carry on: ${and(s.set.players)}` : b ? `Your best alone: ${b} darts` : GAMES[k].say;
      t.classList.toggle('on', !!s);
    }
  }
  async function open(kind) {
    const s = saved(kind);
    if (s) { if (await ask(`Carry on with ${and(s.set.players)}?`, 'Carry on', 'New game')) return start(s.set, s.thrown); }
    const last = read('oche-players', []), n = GAMES[kind].min;
    const names = last.length >= n ? last.slice(0, GAMES[kind].max) : [myName() || 'Player 1', 'Player 2'];
    plan = { kind, start: 501, legs: 1, lives: 3, jump: false, ...read('oche-set-' + kind, {}), players: names, numbers: numbers(8) };
    go('setup');
  }

  /* ---- setting one up ---- */
  const choice = (label, key, options) => {
    const box = el('div', '', 'pick'), row = el('div'); box.append(el('p', label), row); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    for (const [v, t] of options) { const b = el('button', t); b.type = 'button'; b.setAttribute('aria-pressed', plan[key] === v); b.onclick = () => { plan[key] = v; buzz(8); drawSetup(); }; row.append(b); }
    return box;
  };
  function drawSetup() {
    if (!plan) return go('games');
    const G = GAMES[plan.kind]; $('setName').textContent = G.name; $('setSay').textContent = G.say;
    $('setPlayers').replaceChildren(...plan.players.map((n, i) => {
      const li = el('li'), f = el('input'); f.value = n; f.maxLength = 14; f.setAttribute('aria-label', `Player ${i + 1}`); f.autocomplete = 'off'; f.enterKeyHint = 'done';
      f.oninput = () => plan.players[i] = f.value; f.onfocus = () => f.select(); f.onkeydown = e => { if (e.key === 'Enter') f.blur(); };
      li.append(el('b', i + 1), f);
      if (plan.kind === 'killer') { const d = el('button', 'D' + plan.numbers[i], 'num'); d.type = 'button'; d.setAttribute('aria-label', `${n} has double ${plan.numbers[i]}. Change it.`); d.onclick = () => { const free = numbers(20).find(x => !plan.numbers.slice(0, plan.players.length).includes(x)); plan.numbers[i] = free; buzz(8); drawSetup(); }; li.append(d); }
      if (plan.players.length > G.min) { const x = el('button', '', 'off'); x.type = 'button'; x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.setAttribute('aria-label', `Remove ${n}`); x.onclick = () => { plan.players.splice(i, 1); plan.numbers.push(...plan.numbers.splice(i, 1)); buzz(8); drawSetup(); }; li.append(x); }
      return li;
    }));
    $('setAdd').hidden = plan.players.length >= G.max;
    $('setOptions').replaceChildren(...{
      501: [choice('Start from', 'start', [[301, '301'], [501, '501'], [701, '701']]), choice('First to', 'legs', [[1, '1 leg'], [2, '2'], [3, '3'], [5, '5']])],
      killer: [choice('Lives each', 'lives', [[3, '3'], [5, '5'], [7, '7']])],
      clock: [choice('Doubles and trebles', 'jump', [[false, 'Count as one'], [true, 'Jump ahead']])],
    }[plan.kind]);
    $('setNote').textContent = { 501: 'Key in your three-dart total after each visit. The referee does the rest.', killer: 'Tap a double to swap it. Hit your own double once you are a killer and you lose a life.', clock: plan.jump ? 'A double moves you on two numbers, a treble three.' : 'Any part of the number counts.' }[plan.kind];
  }
  $('setAdd').onclick = () => { plan.players.push('Player ' + (plan.players.length + 1)); buzz(8); drawSetup(); };
  $('setForm').onsubmit = e => {
    e.preventDefault(); const names = plan.players.map((n, i) => n.trim() || 'Player ' + (i + 1));
    if (new Set(names.map(n => n.toLowerCase())).size < names.length) return toast('Give everyone a different name.');
    store.set('oche-players', JSON.stringify(names)); const { start: s, legs, lives, jump, kind } = plan; store.set('oche-set-' + kind, JSON.stringify({ start: s, legs, lives, jump }));
    start({ kind, players: names, start: s, legs, lives, jump, numbers: plan.numbers.slice(0, names.length) }, []);
  };

  /* ---- playing ---- */
  async function awake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view() === 'local') awake(); });
  function start(s, t) { set = s; thrown = t; g = replay(set, thrown); entry = note = ''; go('local'); awake(); buzz(30); if (!t.length) call('on'); }
  function leave() { lock?.release?.(); lock = null; hush(); go('games'); }
  function add(e) {
    const who = g.turn, was = g.players[who]; thrown.push(e); const before = g; g = replay(set, thrown); keep(); entry = ''; note = '';
    call(g.calls);
    if (set.kind === '501') {
      if (e.out) { buzz([40, 60, 90]); if (g.winner === null) note = `${was.name} takes leg ${before.leg} in ${was.legDarts + e.d} darts.`; }
      else note = `${was.name}: ${g.players[who].last === 'Bust' ? 'bust, stays on ' + was.left : e.s ? `${e.s} scored, ${was.left - e.s} left` : 'no score'}.`;
    } else if (e.p >= 0 || e.m) buzz(30); else buzz(8);
    if (g.winner !== null) { buzz([40, 60, 90]); if (set.players.length === 1 && (set.kind === 'clock' && !set.jump || set.kind === '501' && set.start === 501)) { const d = set.kind === '501' ? g.players[0].best : g.players[0].darts, b = best(); if (!(b[set.kind] <= d)) { b[set.kind] = d; store.set('oche-best', JSON.stringify(b)); } } }
    draw();
  }
  function undo() { if (!thrown.length) return; const e = thrown.pop(); g = replay(set, thrown); keep(); hush(); buzz(15); note = 'Taken back.'; entry = ''; draw(); return e; }
  $('locUndo').onclick = undo; $('locBack').onclick = leave; $('wonUndo').onclick = undo;
  $('locRef').onclick = () => { setCalling(!calling()); refIcon(); toast(calling() ? 'Referee on' : 'Referee off', 1500); };
  function refIcon() { $('locRef').setAttribute('aria-pressed', calling()); }

  const pips = (n, of) => { const s = el('span', '', 'pips'); s.setAttribute('aria-label', plural(n, 'life').replace('lifes', 'lives')); for (let i = 0; i < of; i++) s.append(el('i', '', i < n ? 'in' : '')); return s; };
  const thrownDots = () => { const s = el('span', '', 'dots'); s.setAttribute('aria-label', `Dart ${g.dart + 1} of 3`); for (let i = 0; i < 3; i++) s.append(el('i', '', i < g.dart ? 'in' : i === g.dart ? 'now' : '')); return s; };
  const avg = p => p.darts ? (p.scored / p.darts * 3).toFixed(1) : '–';

  function draw() {
    if (!g) return go('games');
    const over = g.winner !== null, me = g.players[g.turn]; refIcon();
    $('locTitle').textContent = set.kind === '501' ? set.legs > 1 ? `${set.start}, leg ${g.leg}` : String(set.start) : GAMES[set.kind].name; $('locUndo').disabled = !thrown.length;
    $('locPlay').hidden = over; $('won').hidden = !over; $('locPlay').dataset.kind = set.kind; if (over) return drawWon();
    for (const k of ['501', 'killer', 'clock']) $('p-' + k).hidden = k !== set.kind;
    if (set.kind === '501') {
      $('x-scores').dataset.n = Math.min(3, g.players.length);
      $('x-scores').replaceChildren(...g.players.map((p, i) => { const li = el('li', '', i === g.turn ? 'now' : ''), top = el('p', p.name); if (set.legs > 1) top.append(el('b', p.legs)); li.append(top, el('strong', p.left), el('small', `Avg ${avg(p)}`)); return li; }));
      $('x-scores').querySelector('.now')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const way = finish(me.left), key = me.left + '/' + g.turn; if ($('x-board').dataset.k !== key) { $('x-board').dataset.k = key; $('x-board').innerHTML = way ? litBoard(way) : board([]); }
      $('x-who').textContent = `${me.name} to throw`; $('x-left').textContent = me.left; $('x-way').replaceChildren(...(way || []).map(b => el('li', b[0] === 'S' ? b.slice(1) : b)));
      $('x-msg').textContent = note || (me.darts ? `${me.legDarts} darts in this leg.` : 'Key in your three-dart total.'); $('x-entry').textContent = entry; $('x-out').hidden = !way; $('x-out').textContent = `Checked out ${me.left}`;
    }
    if (set.kind === 'killer') {
      $('k-who').textContent = me.name; $('k-dots').replaceChildren(thrownDots());
      $('k-say').textContent = me.killer ? 'is a killer. Tap anyone whose double you hit.' : `needs double ${me.number} to become a killer.`;
      $('k-rows').replaceChildren(...g.players.map((p, i) => {
        const b = el('button', '', [i === g.turn ? 'now' : '', p.killer ? 'armed' : '', p.out ? 'gone' : ''].join(' ')); b.type = 'button'; b.disabled = p.out || !me.killer && p !== me;
        const mid = el('span', p.name, 'nm'); mid.append(el('small', p.out ? 'Out' : p.killer ? 'Killer' : 'Not a killer yet')); b.append(el('b', 'D' + p.number), mid, pips(p.lives, set.lives)); b.onclick = () => add({ p: i }); return b;
      }));
    }
    if (set.kind === 'clock') {
      const n = me.at, bull = n === 21; $('c-who').textContent = me.name; $('c-num').textContent = bull ? 'Bull' : n; $('c-num').classList.toggle('bull', bull); $('c-dots').replaceChildren(thrownDots());
      const key = String(n); if ($('c-board').dataset.k !== key) { $('c-board').dataset.k = key; $('c-board').innerHTML = litBoard(bull ? ['25', 'Bull'] : ['S' + n, 'D' + n, 'T' + n], false); }
      $('c-rows').hidden = g.players.length < 2; $('c-rows').replaceChildren(...g.players.map((p, i) => { const li = el('li', '', i === g.turn ? 'now' : ''), bar = el('i'); bar.style.setProperty('--p', (p.at - 1) / 21); li.append(el('span', p.name), bar, el('b', p.at === 21 ? 'Bull' : p.at)); return li; }));
      const more = set.jump && !bull; $('c-more').hidden = !more; $('c-hit').textContent = bull ? 'Hit the bull' : more ? `Single ${n}` : `Hit ${n}`; $('c-tot').textContent = plural(me.darts, 'dart') + ' so far';
    }
  }
  function drawWon() {
    const w = g.players[g.winner], solo = g.players.length === 1, k = set.kind, d = k === '501' ? solo && set.legs === 1 ? w.darts : w.best : w.darts;
    $('wonTop').textContent = solo ? 'Game shot!' : k === 'killer' ? 'Last one standing' : 'Game shot, and the match!'; $('wonName').textContent = solo ? plural(d, 'dart') : w.name; $('wonName').classList.toggle('long', $('wonName').textContent.length > 7);
    $('wonSub').textContent = k === '501' ? `${solo ? '' : set.legs > 1 ? `${w.legs} ${w.legs === 1 ? 'leg' : 'legs'}, ` : ''}average ${avg(w)}, best visit ${w.high}` : k === 'killer' ? `${plural(w.lives, 'life').replace('lifes', 'lives')} left, ${plural(w.darts, 'dart')} thrown` : solo ? `${Math.round(100 * w.hits / w.darts)}% of them hit` : `Round the board in ${plural(w.darts, 'dart')}`;
    const rows = g.players.map((p, i) => ({ p, i })).sort((a, b) => (b.i === g.winner) - (a.i === g.winner) || (k === '501' ? b.p.legs - a.p.legs || a.p.left - b.p.left : k === 'clock' ? b.p.at - a.p.at : 0));
    $('wonRows').hidden = solo; $('wonRows').replaceChildren(...rows.map(({ p }) => { const li = el('li'); li.append(el('span', p.name), el('b', k === '501' ? set.legs > 1 ? plural(p.legs, 'leg') : p.left ? `${p.left} left` : 'Won' : k === 'clock' ? p.at > 21 ? 'Home' : p.at === 21 ? 'Needed the bull' : `Reached ${p.at}` : p.out ? 'Out' : 'Won')); if (k === '501') li.append(el('small', `Avg ${avg(p)}`)); return li; }));
  }
  $('wonAgain').onclick = () => { const s = { ...set }; if (s.kind === 'killer') s.numbers = numbers(s.players.length); if (s.players.length > 1) { s.players = [...s.players.slice(1), s.players[0]]; } start(s, []); }; // the order moves round, so somebody else throws first
  $('wonMenu').onclick = leave;
  $('wonShare').onclick = () => { const w = g.players[g.winner]; share(`${GAMES[set.kind].name} on The Oche: ${g.players.length > 1 ? `${w.name} won` : 'done'}${set.kind === '501' ? `, averaging ${avg(w)}` : ` in ${w.darts} darts`}.`, null); };

  /* 501's keypad */
  function press(k) {
    if (view() !== 'local' || !g || g.winner !== null || set.kind !== '501') return false; note = '';
    if (k === 'Enter') { enter(); return true; }
    if (k === 'Backspace') entry = entry.slice(0, -1); else if (entry.length < 3) entry = entry === '0' ? k : entry + k;
    draw(); return true;
  }
  function enter() {
    const n = +entry, me = g.players[g.turn];
    if (entry === '') { note = 'Key in your three-dart total first.'; return draw(); }
    if (n > 180 || IMPOSSIBLE.includes(n)) { entry = ''; note = `${n} can't be scored with three darts.`; draw(); buzz(60); return; }
    if (n === me.left && fewest(n)) return out(); add({ s: n, d: 3 });
  }
  async function out() { // how many darts the finish took
    const me = g.players[g.turn], n = me.left, lo = fewest(n); if (!lo) return;
    $('outHead').textContent = `${n} checkout!`; $('outSay').textContent = `How many darts did ${me.name} use?`; for (const b of $('outDarts').children) b.disabled = +b.dataset.n < lo; $('out').returnValue = ''; $('out').showModal();
    const v = await new Promise(ok => $('out').addEventListener('close', () => ok($('out').returnValue), { once: true }));
    if (v === 'bust') add({ s: n, d: 3 }); else if (+v) add({ s: n, d: +v, out: true }); else { entry = ''; draw(); }
  }
  $('x-keys').onclick = e => { const b = e.target.closest('button'); if (b) { buzz(8); press(b.dataset.k); } };
  $('x-out').onclick = out; $('outDarts').onclick = e => { if (e.target.dataset.n) $('out').close(e.target.dataset.n); }; $('outBust').onclick = () => $('out').close('bust'); $('outBack').onclick = () => $('out').close('');
  $('k-miss').onclick = () => add({ p: -1 }); $('k-end').onclick = () => { const t = g.turn, d = 3 - g.dart; for (let i = 0; i < d && g.turn === t; i++) { thrown.push({ p: -1 }); g = replay(set, thrown); } keep(); buzz(15); draw(); };
  $('c-miss').onclick = () => add({ m: 0 }); $('c-hit').onclick = () => add({ m: 1 }); $('c-dbl').onclick = () => add({ m: 2 }); $('c-tre').onclick = () => add({ m: 3 });
  for (const k of Object.keys(GAMES)) $('tile-' + k).onclick = () => { buzz(8); open(k); };
  return { hub, draw, drawSetup, press, leave };
}
