// Friends on their own phones: the room, the playlist and the standings. The games themselves are drawn by local.js.
import { GAMES, replay } from './games.js';
import { USUAL } from './bot.js';
import { call as shout } from './ref.js';

export function lobbies({ $, el, call, go, ask, share, toast, buzz, site, view, loggedIn, local, isPro, openPro, toComp }) {
  let wanted = null, ws = null, code = null, me = null, L = null, tries = 0, beat = 0, retry = 0, heard = 0, seen = '';
  const title = x => x.kind === '501' ? String(x.start ?? 501) : GAMES[x.kind].name, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, name = i => L.members.find(m => m.id === i)?.name ?? 'Someone', boss = () => L?.boss === me, and = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0];
  const send = m => { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } toast('Reconnecting. Try that again in a moment.'); return false; };

  /* ---- staying connected ---- */
  function connect(ticket) {
    clearTimeout(retry); const s = new WebSocket(`${site.replace(/^http/, 'ws')}/api/lobby/live?code=${code}&ticket=${ticket}`); ws?.close(); ws = s; heard = Date.now();
    s.onopen = () => { tries = 0; $('lobNet').hidden = true; };
    s.onmessage = e => { if (ws !== s) return; heard = Date.now(); if (e.data === 'pong') return; const d = JSON.parse(e.data);
      if (d.t === 'no') { if (d.pro) openPro(d.why); else toast(d.why, 4500); local().refused(); draw(); } else if (d.t === 'bye') { const k = d.kicked; stop(); toast(k ? 'The host removed you from the lobby.' : 'That lobby has closed.'); go('lobby'); } else if (d.t === 'lobby') { const was = L; me = d.me; L = d.lobby; if (was?.thrown?.length !== L.thrown?.length || was?.leg !== L.leg) waitedFrom = Date.now(); update(); } };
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

  function enterWith(r) { if (code) { send({ t: 'leave' }); stop(); } code = r.code; remember(); connect(r.ticket); go('lobby'); } // already let in, for a league match

  /* ---- each time the room changes ---- */
  function update() {
    const tossing = L.phase === 'toss', playing = tossing || L.phase !== 'room' && L.set, key = L.phase === 'room' ? 'room' : 'match';
    if (playing) { const at = L.order.indexOf(me); link.id = me; link.may = boss() || !!L.fix; link.chooser = name(L.boss); local()[tossing ? 'toss' : 'remote'](L, at, link); if (seen !== 'match') { seen = key; if (['lobby', 'local', 'games', 'home'].includes(view())) go('local'); } }
    else { if (seen === 'match') { local().off(); seen = key; if (view() === 'local') go('lobby'); } seen = key; }
    if (view() === 'lobby') draw(); away();
  }
  function away() { // somebody everyone is waiting for has dropped off
    let who = null; if (L?.phase === 'toss' && L.toss.how === 'bull' && L.toss.won === null) { who = L.members.find(m => L.toss.ids.includes(m.id) && !L.toss.throws[m.id] && !m.here); if (who?.id === me) who = null; } if (L?.phase === 'play') { const g = replay(L.set, L.thrown), m = i => L.members.find(x => x.id === L.order[i]);
      if (L.set.kind !== 'ten') who = m(g.turn); else if (g.players.every((p, i) => p.done || p.out || !m(i)?.here)) who = m(g.players.findIndex(p => !p.done && !p.out)); if (who?.here || who?.id === me) who = null; }
    $('lobAway').hidden = !who || view() !== 'local'; if (!who) return; $('lobAwaySay').textContent = `${who.name} is away.${boss() ? '' : ` ${name(L.boss)} can play on without them.`}`; const wait = L.fix ? Math.ceil(((who.away ?? Date.now()) + who.claim - Date.now()) / 1000) : 0; if (L.fix) $('lobAwaySay').textContent = `${who.name} is away.${wait > 0 ? ` If they're not back in ${wait} seconds you can claim the match.` : ''}`; $('lobSkip').hidden = !boss() || wait > 0; $('lobSkip').textContent = L.fix ? 'Claim the match' : `Play on without ${who.name}`;
    $('lobSkip').onclick = async () => { if (await ask(L.fix ? `Claim the match? It goes down as a win for you.` : `Play on without ${who.name}? They're out of this match.`, L.fix ? 'Claim it' : 'Play on', 'Wait')) send({ t: 'kick', id: who.id }); };
  }
  const link = {
    send: (e, n) => send({ t: 'throw', e, n }), undo: () => send({ t: 'undo' }), toss: how => send({ t: 'toss', how }), bull: mark => send({ t: 'bull', mark }),
    leave: async () => { // walking out of an online match loses it
      const playing = L?.ids?.includes(me) && L.phase !== 'over' && L.phase !== 'room'; if (!code) return go('games');
      if (!await ask(playing ? "Leave the match? You'll lose it, and you can't come back." : 'Leave the lobby?', playing ? 'Leave and lose' : 'Leave', 'Stay')) return;
      send({ t: 'leave' }); stop(); go('games'); if (playing) toast('You left, so that one goes down as a loss.', 3500);
    },
    standings(g, set) { // between legs, and at the end
      const over = L.phase === 'over', last = L.results.at(-1), won = (last?.won ?? []).map(name), ten = set.kind === 'ten', top = Math.max(...L.members.filter(m => m.playing && !m.gone).map(m => m.points)), tie = !!L.level;
      const champs = (L.champs ?? []).map(name), head = over ? tie ? 'All square' : and(champs) : and(won);
      $('wonTop').textContent = over ? tie ? `${and(champs)} are level at the top` : ten ? 'Random ten' : L.fix ? 'Wins the match' : L.legs.length > 1 ? 'Wins the playlist' : title(set) : `${last?.decider ? 'Decider' : title(set)} goes to`;
      $('wonName').textContent = head ?? ''; $('wonName').classList.toggle('long', (head ?? '').length > 7);
      const w = g.players[g.winner]; $('wonSub').textContent = ten ? w ? `All ten in ${w.darts} darts` : '' : over && (L.fix || L.legs.length > 1) ? tie ? 'One leg of 301 settles it.' : L.fix ? L.members.some(m => m.playing && m.gone) ? 'The other player left, so it goes down as a win.' : `${L.members.filter(m => m.playing).map(m => m.points).sort((a, b) => b - a).join(' - ')} in legs. ${L.fix.kind === 'cup' ? 'Through to the next round.' : 'Five points.'}` : `${top} of ${plural(L.legs.length, 'leg')} won` : set.kind === '501' ? w ? `${set.start} in ${w.darts} darts, average ${(w.scored / w.darts * 3).toFixed(1)}` : '' : set.kind === 'killer' ? 'Last one standing' : w ? `Round the board in ${w.darts} darts` : '';
      const rows = ten ? [...g.players].map((p, i) => ({ name: p.name, id: L.order[i], v: p.out ? 'Left, lost' : plural(p.darts, 'dart'), k: p.out ? 1e9 : p.darts })).sort((a, b) => a.k - b.k) : L.members.filter(m => m.playing).map(m => ({ name: m.name, id: m.id, v: m.gone ? 'Left, lost' : plural(m.points, 'leg'), k: m.gone ? 99 : -m.points })).sort((a, b) => a.k - b.k);
      $('wonRows').hidden = false; $('wonRows').replaceChildren(...rows.map(r => { const li = el('li', '', r.id === me ? 'me' : ''); li.append(el('span', r.id === me ? `${r.name} (you)` : r.name), el('b', r.v)); return li; }));
      const next = L.legs[L.leg + 1]; $('wonLeave').hidden = !!L.fix && over;
      if (L.fix) { $('wonNext').hidden = false; $('wonRoom').hidden = true; $('wonWait').textContent = over ? '' : `First to ${L.fix.first} legs.`; $('wonNext').textContent = over ? `Back to the ${L.fix.kind === 'cup' ? 'knockout' : 'league'}` : `Next: ${title(next)}, leg ${L.leg + 2}`; $('wonNext').onclick = () => { buzz(15); if (!over) return send({ t: 'next' }); const c = L.fix.comp; send({ t: 'room' }); send({ t: 'leave' }); stop(); toComp(c); }; return; }
      $('wonNext').hidden = over && !(tie && boss()) && !boss(); $('wonNext').textContent = over ? tie && boss() ? 'Play the decider' : 'Back to the lobby' : `Next: ${title(next)}, leg ${L.leg + 2} of ${L.legs.length}`;
      $('wonNext').onclick = () => { buzz(15); send({ t: over ? tie ? 'decider' : 'room' : 'next' }); }; $('wonRoom').hidden = !(over && tie && boss()); $('wonWait').textContent = over && !boss() ? `Waiting for ${name(L.boss)} to ${tie ? 'start the decider' : 'go back to the lobby'}.` : '';
    },
  };
  $('wonRoom').onclick = () => send({ t: 'room' }); $('wonLeave').onclick = () => link.leave();

  let sliding = false; addEventListener('pointerup', () => setTimeout(() => { if (sliding) { sliding = false; if (view() === 'lobby') draw(); } }, 250)); // don't redraw a slider from under someone's thumb

  /* ---- the room ---- */
  const list = l => send({ t: 'list', list: l });
  function draw() {
    const inside = !!code; $('lobOut').hidden = inside; $('lobIn').hidden = !inside || !L; $('lobWait').hidden = !inside || !!L; $('lobBack').hidden = inside; $('lobFree').textContent = !loggedIn() ? '' : isPro() ? 'You have Pro, so play as much as you like.' : 'Free players get three online legs a day. Playing the computer offline is unlimited.'; if (!L || sliding) return;
    const fix = L.fix, host = boss() && !fix, busy = L.phase !== 'room', legs = L.list.reduce((n, x) => n + x.legs, 0);
    $('lobTitle').textContent = fix ? fix.title : 'Your lobby'; $('lobFix').hidden = !fix; if (fix) $('lobFix').textContent = `${fix.kind === 'cup' ? 'Knockout' : 'League'} match: ${L.list[0].start}, ${fix.first === 1 ? 'one leg' : `first to ${fix.first} legs`}.`; $('lobHead').hidden = $('lobMode').hidden = !!fix;
    $('lobCode').textContent = code; $('lobBusy').hidden = !busy;
    $('lobWho').replaceChildren(...L.members.map(m => {
      const li = el('li', '', m.here ? '' : 'away'), bot = m.level !== undefined, n = el('span', m.id === me ? `${m.name} (you)` : m.name, 'botname'); li.append(el('i', '', 'dot'), n);
      const tags = [m.id === L.boss && 'Host', !m.here ? 'Away' : !bot && (m.pro ? 'Pro' : `${plural(m.free ?? 0, 'free leg')} left today`)].filter(Boolean); if (tags.length) n.append(el('small', tags.join(', ')));
      if (bot) { li.className = 'bot'; if (host && !busy) { const k = local().slider(m.level, m.name, null, v => { sliding = false; send({ t: 'bot', id: m.id, level: v }); }); k.addEventListener('pointerdown', () => sliding = true); li.append(k); } else li.append(el('em', `Level ${m.level}`, 'lvl')); }
      if (host && m.id !== me) { const x = el('button', '', 'off'); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.setAttribute('aria-label', `Remove ${m.name}`); x.onclick = async () => { if (bot || await ask(`Remove ${m.name} from the lobby?`, 'Remove')) send({ t: 'kick', id: m.id }); }; li.append(x); }
      return li;
    }));
    $('lobVerify').hidden = !!fix || !host || busy; $('lobVerify').setAttribute('aria-checked', !!L.verify); $('lobVerSay').hidden = !L.verify; $('lobCam').setAttribute('aria-checked', local().camOn());
    $('lobBot').hidden = !host || busy || L.members.length >= 6;
    const ten = L.mode === 'ten', one = L.mode === 'one';
    for (const b of $('lobMode').children) { b.setAttribute('aria-pressed', b.dataset.mode === L.mode); b.disabled = !host || busy; b.classList.toggle('locked', b.dataset.mode !== 'one' && !isPro() && L.mode !== b.dataset.mode); }
    $('lobList').hidden = ten; $('lobAdd').hidden = ten || !host || busy; $('lobTen').hidden = !ten; for (const b of $('lobAdd').children) { const x = { 501: '501', killer: 'Killer', clock: 'Clock' }[b.dataset.k]; b.textContent = one ? x : 'Add ' + x; b.setAttribute('aria-pressed', one && L.list[0]?.kind === b.dataset.k); } $('lobAdd').classList.toggle('one', one);
    $('lobList').replaceChildren(...L.list.map((x, i) => {
      const li = el('li', '', x.kind === 'killer' ? 'k' : x.kind === 'clock' ? 'c' : 'x'), edit = f => { const l = structuredClone(L.list); f(l); buzz(8); list(l); }, t = el('div'); t.append(el('b', x.kind === '501' ? x.start : GAMES[x.kind].name));
      const opt = el(host && !busy ? 'button' : 'small', x.kind === '501' ? 'Change start' : x.kind === 'killer' ? `${x.lives} lives` : x.jump ? 'Trebles jump' : 'All count as one', 'opt'); if (x.kind === '501' && (!host || busy)) opt.textContent = 'Double to finish';
      if (host && !busy) opt.onclick = () => edit(l => { const y = l[i]; if (y.kind === '501') y.start = { 301: 501, 501: 701, 701: 301 }[y.start]; else if (y.kind === 'killer') y.lives = y.lives === 3 ? 5 : 3; else y.jump = !y.jump; }); t.append(opt); li.append(t);
      const s = el('div', '', 'step'), n = el('output', x.legs); n.append(el('small', x.legs === 1 ? 'leg' : 'legs'));
      if (host && !busy) { const most = one && !isPro() ? 3 : 9, less = el('button', x.legs === 1 && !one ? '×' : '−'), more = el('button', '+'); less.disabled = one && x.legs === 1; less.setAttribute('aria-label', x.legs === 1 && !one ? `Take out ${GAMES[x.kind].name}` : 'One leg fewer'); more.disabled = x.legs >= 9; more.setAttribute('aria-label', 'One leg more'); less.onclick = () => edit(l => { if (l[i].legs === 1) l.splice(i, 1); else l[i].legs--; }); more.onclick = () => x.legs >= most ? openPro('Free players get three online legs a day. Pro has no limit.') : edit(l => l[i].legs++); s.append(less, n, more);
        if (i) { const up = el('button', '', 'up1'); up.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>'; up.setAttribute('aria-label', `Play ${GAMES[x.kind].name} earlier`); up.onclick = () => edit(l => l.splice(i - 1, 0, l.splice(i, 1)[0])); li.prepend(up); } } else s.append(n);
      li.append(s); return li;
    }));
    const ready = L.members.filter(m => m.here).length; $('lobSum').textContent = ten ? 'Everyone plays at once on their own board. Fewest darts wins.' : legs === 1 ? 'One leg, winner takes it.' : legs ? `${plural(legs, 'leg')} in all. A point a leg, and the most points wins.` : 'Add a game to start your playlist.';
    if (fix) { $('lobList').hidden = $('lobAdd').hidden = true; $('lobSum').textContent = 'The result goes straight into the table. Leave once it has started and you lose.'; if (fix.kind === 'cup') $('lobSum').textContent = 'The winner goes through. Leave once it has started and you lose.'; }
    $('lobGo').hidden = !(host || fix) || busy; $('lobGo').disabled = ready < 2 || !ten && !legs; $('lobHold').textContent = fix && !busy ? ready < 2 ? `Waiting for ${L.members.find(m => m.id !== me)?.name ?? (fix.other === L.members.find(m => m.id === me)?.name ? 'the other player' : fix.other)}. They can come in from the app, or tap Invite to message them.` : 'Both here. Whoever is ready can start.' : busy ? 'A match is under way. You can watch, or wait for the next one.' : host ? ready < 2 ? 'Invite a mate, or add the computer.' : '' : `Waiting for ${name(L.boss)} to start.`;
  }
  $('lobNew').onclick = () => { buzz(8); enter('lobby', {}); };
  $('lobForm').onsubmit = e => { e.preventDefault(); const c = $('lobEnter').value.trim(); if (c) { document.activeElement?.blur(); enter('lobby/join', { code: c }); } };
  $('lobInvite').onclick = () => share(L?.fix ? `I'm ready for our ${L.fix.title} match on The Oche` : `Join my darts lobby on The Oche. Code ${code}`, `${site}/?lobby=${code}`);
  $('lobVerify').onclick = () => { buzz(8); send({ t: 'verify', on: !L.verify }); }; $('lobCam').onclick = () => { buzz(8); local().setCam(!local().camOn()); draw(); };
  $('lobBot').onclick = () => { buzz(8); send({ t: 'bot', level: USUAL }); };
  $('lobMode').onclick = e => { const b = e.target.closest('button'); if (!b) return; buzz(8); const m = b.dataset.mode; if (m !== 'one' && !isPro()) return openPro(m === 'ten' ? 'Random ten comes with Pro.' : 'Playlists come with Pro. Mix your games, set the legs, and see who wins the lot.'); send({ t: 'mode', mode: m }); };
  $('lobAdd').onclick = e => { const b = e.target.closest('button'); if (b) { buzz(8); list(L.mode === 'one' ? [{ kind: b.dataset.k, legs: L.list[0]?.legs ?? 1 }] : [...L.list, { kind: b.dataset.k, legs: 1 }]); } };
  $('lobGo').onclick = () => { buzz(30); send({ t: 'start' }); }; $('lobLeave').onclick = () => link.leave(); $('lobWatch').onclick = () => go('local');
  setInterval(() => { if (L?.fix && view() === 'local') away(); }, 1000);
  return { enterWith, draw, resume: () => { const w = wanted; wanted = null; if (w && loggedIn()) enter(w.path, w.body); return !!w; }, join: c => enter('lobby/join', { code: c }), back: async () => { let c, t; try { [c, t] = JSON.parse(localStorage.getItem('oche-lobby')); } catch {} if (!c || code || !loggedIn() || Date.now() - t > 6 * 36e5) return; try { const r = await call('lobby/join', { code: c }); code = r.code; remember(); connect(r.ticket); go('lobby'); } catch { stop(); } }, recheck: () => { if (code) { tries = 0; const old = ws; ws = null; old?.close(); again(); } }, here: () => !!code, live: () => !!L && L.phase !== 'room', quit: () => { if (code) { send({ t: 'leave' }); stop(); } } };
}
