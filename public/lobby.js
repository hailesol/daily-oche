// Friends on their own phones: the room, the playlist and the standings. The games themselves are drawn by local.js.
import { GAMES, replay } from './games.js';
import { LEVELS } from './bot.js';
import { call as shout } from './ref.js';

export function lobbies({ $, el, call, go, ask, share, toast, buzz, site, view, loggedIn, local }) {
  let wanted = null, ws = null, code = null, me = null, L = null, tries = 0, beat = 0, retry = 0, heard = 0, seen = '';
  const title = x => x.kind === '501' ? String(x.start ?? 501) : GAMES[x.kind].name, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, name = i => L.members.find(m => m.id === i)?.name ?? 'Someone', boss = () => L?.boss === me, and = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0];
  const send = m => { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } toast('Reconnecting. Try that again in a moment.'); return false; };

  /* ---- staying connected ---- */
  function connect(ticket) {
    clearTimeout(retry); const s = new WebSocket(`${site.replace(/^http/, 'ws')}/api/lobby/live?code=${code}&ticket=${ticket}`); ws?.close(); ws = s; heard = Date.now();
    s.onopen = () => { tries = 0; $('lobNet').hidden = true; };
    s.onmessage = e => { if (ws !== s) return; heard = Date.now(); if (e.data === 'pong') return; const d = JSON.parse(e.data);
      if (d.t === 'no') { toast(d.why, 3500); draw(); } else if (d.t === 'bye') { const k = d.kicked; stop(); toast(k ? 'The host removed you from the lobby.' : 'That lobby has closed.'); go('lobby'); } else if (d.t === 'lobby') { const was = L; me = d.me; L = d.lobby; if (was?.thrown?.length !== L.thrown?.length || was?.leg !== L.leg) waitedFrom = Date.now(); update(); } };
    s.onclose = () => { if (ws !== s) return; ws = null; if (code) again(); };
  }
  function again() { clearTimeout(retry); $('lobNet').hidden = false; retry = setTimeout(async () => { if (!code) return; try { connect((await call('lobby/join', { code })).ticket); } catch (e) { if (e.status === 0 || e.status >= 500 || e.status === 429) { tries++; again(); } else { stop(); toast(e.message, 4000); go('lobby'); } } }, Math.min(8000, 400 * 2 ** tries)); }
  setInterval(() => { if (!ws || document.hidden) return; if (Date.now() - heard > 25000) { const old = ws; ws = null; old.close(); again(); } else if (ws.readyState === 1) ws.send('ping'); }, 10000);
  let waitedFrom = 0; setInterval(() => { if (L?.phase === 'play' && !document.hidden && ws?.readyState === 1 && Date.now() - waitedFrom > 20000) { waitedFrom = Date.now(); send({ t: 'look' }); } }, 5000);
  addEventListener('online', () => { if (code) { tries = 0; const old = ws; ws = null; old?.close(); again(); } }); addEventListener('offline', () => { if (code) $('lobNet').hidden = false; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && code) { if (!ws || ws.readyState > 1 || Date.now() - heard > 20000) { tries = 0; const old = ws; ws = null; old?.close(); again(); } } });
  function stop() { const old = ws; code = L = me = ws = null; seen = ''; clearTimeout(retry); old?.close(); local().off(); $('lobNet').hidden = $('lobAway').hidden = true; try { localStorage.removeItem('oche-lobby'); } catch {} }
  const remember = () => { try { localStorage.setItem('oche-lobby', JSON.stringify([code, Date.now()])); } catch {} };

  async function enter(path, body) {
    if (!loggedIn()) { wanted = { path, body }; go('home'); return toast('Create an account or log in first, so your mates know who you are.', 4500); }
    $('lobMsg').textContent = '';
    try { const r = await call(path, body); code = r.code; remember(); connect(r.ticket); if (view() !== 'lobby') go('lobby'); return true; } catch (e) { $('lobMsg').textContent = e.message; if (view() !== 'lobby') { go('lobby'); } return false; }
  }

  /* ---- each time the room changes ---- */
  function update() {
    const playing = L.phase !== 'room' && L.match !== null && L.set, key = L.phase === 'room' ? 'room' : 'match';
    if (playing) { const at = L.order.indexOf(me); local().remote(L, at, link); if (seen !== 'match') { seen = key; if (['lobby', 'local', 'games', 'home'].includes(view())) go('local'); } }
    else { if (seen === 'match') { local().off(); seen = key; if (view() === 'local') go('lobby'); } seen = key; }
    if (view() === 'lobby') draw(); away();
  }
  function away() { // somebody everyone is waiting for has dropped off
    let who = null; if (L?.phase === 'play') { const g = replay(L.set, L.thrown), m = i => L.members.find(x => x.id === L.order[i]);
      if (L.set.kind !== 'ten') who = m(g.turn); else if (g.players.every((p, i) => p.done || p.out || !m(i)?.here)) who = m(g.players.findIndex(p => !p.done && !p.out)); if (who?.here || who?.id === me) who = null; }
    $('lobAway').hidden = !who || view() !== 'local'; if (!who) return; $('lobAwaySay').textContent = `${who.name} has lost connection.${boss() ? '' : ` ${name(L.boss)} can play on without them.`}`; $('lobSkip').hidden = !boss(); $('lobSkip').textContent = `Play on without ${who.name}`;
    $('lobSkip').onclick = async () => { if (await ask(`Play on without ${who.name}? They're out of this match.`, 'Play on', 'Wait')) send({ t: 'kick', id: who.id }); };
  }
  const link = {
    send: (e, n) => send({ t: 'throw', e, n }), undo: () => send({ t: 'undo' }),
    leave: async () => { const playing = L?.ids?.includes(me) && L.phase !== 'over'; if (await ask(playing ? 'Leave the match? The others will play on without you.' : 'Leave the lobby?', 'Leave', 'Stay')) { send({ t: 'leave' }); stop(); go('games'); } },
    standings(g, set) { // between legs, and at the end
      const over = L.phase === 'over', last = L.results.at(-1), won = (last?.won ?? []).map(name), ten = set.kind === 'ten', top = Math.max(...L.members.filter(m => m.playing && !m.gone).map(m => m.points)), tie = !!L.level;
      const champs = (L.champs ?? []).map(name), head = over ? tie ? 'All square' : and(champs) : and(won);
      $('wonTop').textContent = over ? tie ? `${and(champs)} are level at the top` : ten ? 'Random ten' : L.legs.length > 1 ? 'Wins the playlist' : title(set) : `${last?.decider ? 'Decider' : title(set)} goes to`;
      $('wonName').textContent = head ?? ''; $('wonName').classList.toggle('long', (head ?? '').length > 7);
      const w = g.players[g.winner]; $('wonSub').textContent = ten ? w ? `All ten in ${w.darts} darts` : '' : over && L.legs.length > 1 ? tie ? 'One leg of 301 settles it.' : `${top} of ${plural(L.legs.length, 'leg')} won` : set.kind === '501' ? w ? `${set.start} in ${w.darts} darts, average ${(w.scored / w.darts * 3).toFixed(1)}` : '' : set.kind === 'killer' ? 'Last one standing' : w ? `Round the board in ${w.darts} darts` : '';
      const rows = ten ? [...g.players].map((p, i) => ({ name: p.name, id: L.order[i], v: p.out ? 'Left' : plural(p.darts, 'dart'), k: p.out ? 1e9 : p.darts })).sort((a, b) => a.k - b.k) : L.members.filter(m => m.playing).map(m => ({ name: m.name, id: m.id, v: m.gone ? 'Left' : plural(m.points, 'leg'), k: m.gone ? 99 : -m.points })).sort((a, b) => a.k - b.k);
      $('wonRows').hidden = false; $('wonRows').replaceChildren(...rows.map(r => { const li = el('li', '', r.id === me ? 'me' : ''); li.append(el('span', r.id === me ? `${r.name} (you)` : r.name), el('b', r.v)); return li; }));
      const next = L.legs[L.leg + 1]; $('wonNext').hidden = over && !(tie && boss()) && !boss(); $('wonNext').textContent = over ? tie && boss() ? 'Play the decider' : 'Back to the lobby' : `Next: ${title(next)}, leg ${L.leg + 2} of ${L.legs.length}`;
      $('wonNext').onclick = () => { buzz(15); send({ t: over ? tie ? 'decider' : 'room' : 'next' }); }; $('wonRoom').hidden = !(over && tie && boss()); $('wonWait').textContent = over && !boss() ? `Waiting for ${name(L.boss)} to ${tie ? 'start the decider' : 'go back to the lobby'}.` : '';
    },
  };
  $('wonRoom').onclick = () => send({ t: 'room' }); $('wonLeave').onclick = () => link.leave();

  /* ---- the room ---- */
  const list = l => send({ t: 'list', list: l });
  function draw() {
    const inside = !!code; $('lobOut').hidden = inside; $('lobIn').hidden = !inside || !L; $('lobWait').hidden = !inside || !!L; $('lobBack').hidden = inside; if (!L) return;
    const host = boss(), busy = L.phase !== 'room', legs = L.list.reduce((n, x) => n + x.legs, 0);
    $('lobCode').textContent = code; $('lobBusy').hidden = !busy;
    $('lobWho').replaceChildren(...L.members.map(m => {
      const li = el('li', '', m.here ? '' : 'away'), bot = m.level !== undefined, n = el('span', m.id === me ? `${m.name} (you)` : m.name, 'botname'); li.append(el('i', '', 'dot'), n);
      if (!m.here) n.append(el('small', 'Reconnecting')); else if (m.id === L.boss) n.append(el('small', 'Host'));
      if (bot) { const s = el(host && !busy ? 'button' : 'em', LEVELS[m.level].label, 'lvl'); if (host && !busy) { s.setAttribute('aria-label', `${m.name} is set to ${LEVELS[m.level].label}. Change it.`); s.onclick = () => { buzz(8); send({ t: 'bot', id: m.id, level: (m.level + 1) % LEVELS.length }); }; } li.append(s); }
      if (host && m.id !== me) { const x = el('button', '', 'off'); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.setAttribute('aria-label', `Remove ${m.name}`); x.onclick = async () => { if (bot || await ask(`Remove ${m.name} from the lobby?`, 'Remove')) send({ t: 'kick', id: m.id }); }; li.append(x); }
      return li;
    }));
    $('lobBot').hidden = !host || busy || L.members.length >= 6;
    for (const b of $('lobMode').children) { b.setAttribute('aria-pressed', (b.dataset.ten === '1') === L.ten); b.disabled = !host || busy; }
    $('lobList').hidden = $('lobAdd').hidden = L.ten; $('lobAdd').hidden ||= !host || busy; $('lobTen').hidden = !L.ten;
    $('lobList').replaceChildren(...L.list.map((x, i) => {
      const li = el('li', '', x.kind === 'killer' ? 'k' : x.kind === 'clock' ? 'c' : 'x'), edit = f => { const l = structuredClone(L.list); f(l); buzz(8); list(l); }, t = el('div'); t.append(el('b', x.kind === '501' ? x.start : GAMES[x.kind].name));
      const opt = el(host && !busy ? 'button' : 'small', x.kind === '501' ? 'Change start' : x.kind === 'killer' ? `${x.lives} lives` : x.jump ? 'Trebles jump' : 'All count as one', 'opt'); if (x.kind === '501' && (!host || busy)) opt.textContent = 'Double to finish';
      if (host && !busy) opt.onclick = () => edit(l => { const y = l[i]; if (y.kind === '501') y.start = { 301: 501, 501: 701, 701: 301 }[y.start]; else if (y.kind === 'killer') y.lives = y.lives === 3 ? 5 : 3; else y.jump = !y.jump; }); t.append(opt); li.append(t);
      const s = el('div', '', 'step'), n = el('output', x.legs); n.append(el('small', x.legs === 1 ? 'leg' : 'legs'));
      if (host && !busy) { const less = el('button', x.legs === 1 ? '×' : '−'), more = el('button', '+'); less.setAttribute('aria-label', x.legs === 1 ? `Take out ${GAMES[x.kind].name}` : 'One leg fewer'); more.setAttribute('aria-label', 'One leg more'); more.disabled = x.legs >= 9 || legs >= 30; less.onclick = () => edit(l => { if (l[i].legs === 1) l.splice(i, 1); else l[i].legs--; }); more.onclick = () => edit(l => l[i].legs++); s.append(less, n, more);
        if (i) { const up = el('button', '', 'up1'); up.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>'; up.setAttribute('aria-label', `Play ${GAMES[x.kind].name} earlier`); up.onclick = () => edit(l => l.splice(i - 1, 0, l.splice(i, 1)[0])); li.prepend(up); } } else s.append(n);
      li.append(s); return li;
    }));
    const ready = L.members.filter(m => m.here).length; $('lobSum').textContent = L.ten ? 'Everyone plays at once on their own board. Fewest darts wins.' : legs ? `${plural(legs, 'leg')} in all. A point a leg, and the most points wins.` : 'Add a game to start your playlist.';
    $('lobGo').hidden = !host || busy; $('lobGo').disabled = ready < 2 || !L.ten && !legs; $('lobHold').textContent = busy ? 'A match is under way. You can watch, or wait for the next one.' : host ? ready < 2 ? 'Invite a mate, or add the computer.' : '' : `Waiting for ${name(L.boss)} to start.`;
  }
  $('lobNew').onclick = () => { buzz(8); enter('lobby', {}); };
  $('lobForm').onsubmit = e => { e.preventDefault(); const c = $('lobEnter').value.trim(); if (c) { document.activeElement?.blur(); enter('lobby/join', { code: c }); } };
  $('lobInvite').onclick = () => share(`Join my darts lobby on The Oche. Code ${code}`, `${site}/?lobby=${code}`);
  $('lobBot').onclick = () => { buzz(8); send({ t: 'bot', level: 1 }); };
  $('lobMode').onclick = e => { const b = e.target.closest('button'); if (b) { buzz(8); send({ t: 'ten', on: b.dataset.ten === '1' }); } };
  $('lobAdd').onclick = e => { const b = e.target.closest('button'); if (b) { buzz(8); list([...L.list, { kind: b.dataset.k, legs: 1 }]); } };
  $('lobGo').onclick = () => { buzz(30); send({ t: 'start' }); }; $('lobLeave').onclick = () => link.leave(); $('lobWatch').onclick = () => go('local');
  return { draw, resume: () => { const w = wanted; wanted = null; if (w && loggedIn()) enter(w.path, w.body); return !!w; }, join: c => enter('lobby/join', { code: c }), back: async () => { let c, t; try { [c, t] = JSON.parse(localStorage.getItem('oche-lobby')); } catch {} if (!c || code || !loggedIn() || Date.now() - t > 6 * 36e5) return; try { const r = await call('lobby/join', { code: c }); code = r.code; remember(); connect(r.ticket); go('lobby'); } catch { stop(); } }, here: () => !!code, live: () => !!L && L.phase !== 'room', quit: () => { if (code) { send({ t: 'leave' }); stop(); } } };
}
