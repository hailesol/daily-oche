// 501 leagues and knockouts: making them, the table or bracket, and arranging matches. The matches are played in a lobby (see lobby.js).
export function competitions({ $, el, call, go, ask, share, toast, buzz, site, view, loggedIn, isPro, openPro, lobby }) {
  let all = { comps: [], matches: [] }, C = null, code = null, draft = { kind: 'league', start: 501, legs: 2, twice: false, verify: false }, making = false, tab = 'main', timing = null, wanted = null;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : /[sxh]$/.test(w) ? 'es' : 's'}`, rules = c => `${c.start}, ${c.legs === 1 ? 'one leg' : `first to ${c.legs} legs`}`, kind = c => c.kind === 'cup' ? 'Knockout' : 'League';
  const time = ms => { const d = new Date(ms), now = new Date(), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5), t = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' }); return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')} at ${t}`; };
  const roundName = f => f.kind === 'league' ? `Round ${f.round + 1}` : ['Final', 'Semi-final', 'Quarter-final'][f.last - f.round] ?? `Round ${f.round + 1}`;
  const act = async (path, body, said) => { try { const r = await call(path, body); if (said) toast(said); await refresh(); return r; } catch (e) { if (e.status === 402) openPro(e.message); else toast(e.message, 4500); await refresh(); return null; } };

  async function load() { if (!loggedIn()) { all = { comps: [], matches: [] }; return; } try { all = await call('comps'); } catch {} }
  async function refresh() {
    await load(); if (code && ['comp'].includes(view())) { try { const r = await call('comp?code=' + code); if (r.code === code) C = r; } catch (e) { if (e.status === 404) { code = C = null; toast(e.message); go('comps'); } } }
    if (view() === 'comps' || view() === 'comp') draw(); if (view() === 'home') homeMatches(); badge();
  }
  const invites = () => all.matches.filter(f => f.ask && !f.ask.mine && f.ask.agreed === 0);
  const badge = () => { const n = invites().length, b = $('nav').querySelector('[data-v=games]'); b.dataset.n = n || ''; b.setAttribute('aria-label', n ? `Games, ${plural(n, 'match invite')}` : 'Games'); };
  setInterval(() => { if (loggedIn() && !document.hidden && ['home', 'games', 'comps', 'comp'].includes(view()) && !document.querySelector('dialog[open]') && document.activeElement?.tagName !== 'INPUT') refresh().then(() => { if (view() === 'home') homeMatches(); }); }, 12000);

  /* ---- a match and what you can do about it ---- */
  const play = async f => { buzz(15); try { const r = await call('comp/play', { fixture: f.id }); lobby().enterWith(r); } catch (e) { if (e.status === 402) openPro(e.message); else toast(e.message, 4500); refresh(); } };
  function card(f, where) { // one of my matches still to play
    const li = el('li'), t = el('div'), a = f.ask, row = el('div', '', 'pair'), btn = (text, fn, cls = '') => { const b = el('button', text, cls); b.onclick = () => { buzz(8); fn(); }; row.append(b); };
    const due = a?.agreed === 1 && a.at, late = a?.at && a.at - Date.now() < 15 * 60e3;
    t.append(el('b', `${f.vs ?? 'Left'}`), el('small', where ? `${f.compName}, ${roundName(f).toLowerCase()}` : roundName(f))); li.append(t);
    const said = el('p'); li.append(said, row);
    if (f.waiting && (!a || a.at)) { said.textContent = 'The match lobby is open. Go in and play.'; btn('Go to the match', () => play(f), 'go'); }
    else if (a && a.agreed === -1 && a.mine) { said.textContent = `${f.vs} can't make ${a.at ? time(a.at) : 'it now'}.`; btn('Ask again', () => when(f), 'go'); }
    else if (due) { said.textContent = `Agreed for ${time(a.at)}.`; btn(late ? 'Start the match' : 'Play early', () => play(f), late ? 'go' : ''); btn('Change it', () => when(f)); }
    else if (a && !a.mine) { said.textContent = a.at ? `${f.vs} asks for ${time(a.at)}.` : `${f.vs} wants to play now.`; if (a.at) btn('Accept', () => act('comp/answer', { fixture: f.id, yes: true }, `Agreed for ${time(a.at)}`), 'go'); else btn('Play', () => play(f), 'go'); btn(a.at ? 'Another time' : 'Not now', () => a.at ? when(f) : act('comp/answer', { fixture: f.id, yes: false })); if (a.at) { const no = el('button', "Can't make it", 'quiet'); no.onclick = () => act('comp/answer', { fixture: f.id, yes: false }, `${f.vs} will see that`); li.append(no); } }
    else if (a) { said.textContent = a.at ? `You asked for ${time(a.at)}. Waiting for an answer.` : `Invite sent. ${f.vs} will see it in the app.`; if (!a.at) btn('Back to the lobby', () => play(f), 'go'); btn(a.at ? 'Change it' : 'Pick a time', () => when(f)); }
    else { said.remove(); btn('Invite to play', () => when(f), 'go'); }
    return li;
  }
  function when(f) { timing = f; const d = new Date(Date.now() + 36e5), pad = n => String(n).padStart(2, '0'); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0); const local = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
    $('whenHead').textContent = `Play ${f.vs}`; $('whenAt').value = local(d); $('when').showModal(); }
  $('whenNow').onclick = () => { $('when').close(); play(timing); };
  $('whenForm').onsubmit = e => { e.preventDefault(); const at = new Date($('whenAt').value).getTime(); if (!(at > Date.now())) return toast('Pick a time still to come.'); $('when').close(); act('comp/ask', { fixture: timing.id, at }, `${timing.vs} will be asked`); };
  $('whenBack').onclick = () => $('when').close();

  function homeMatches() { const l = all.matches.filter(f => f.ask); $('hMatches').hidden = !l.length; $('hMatchList').replaceChildren(...l.slice(0, 4).map(f => card(f, true))); }

  /* ---- the list, and making one ---- */
  function drawList() {
    const on = loggedIn(), pro = isPro(); $('cpWhy').hidden = on && pro && !making && all.comps.length; $('cpList').hidden = making; $('cpNew').hidden = making; $('cpMake').hidden = !making; $('cpJoin').hidden = making;
    $('cpMatches').hidden = making || !all.matches.length; $('cpMatchList').replaceChildren(...all.matches.map(f => card(f, true)));
    $('cpList').replaceChildren(...all.comps.map(c => { const li = el('li'), b = el('button'); b.append(el('b', c.name), el('small', c.state === 'open' ? `${kind(c)}, ${plural(c.players, 'player')} so far. ${c.own ? 'Start it when everyone is in.' : 'Waiting to start.'}` : c.state === 'done' ? c.won ? 'You won it!' : `Won by ${c.champ ?? 'someone who has left'}` : `${kind(c)}, ${c.todo ? `${plural(c.todo, 'match')} to play` : 'nothing for you to play yet'}`)); b.className = c.state === 'on' && c.todo ? 'todo' : c.state; b.onclick = () => openComp(c.code); li.append(b); return li; }));
    for (const b of $('cpKind').children) b.setAttribute('aria-pressed', b.dataset.kind === draft.kind);
    $('cpSay').textContent = draft.kind === 'cup' ? 'A random draw. Lose and you are out. The last one standing takes it.' : 'Everyone plays everyone. Five points for a win, none for a loss.';
    const pick = (label, key, opts) => { const box = el('div', '', 'pick'), row = el('div'); box.append(el('p', label), row); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label); for (const [v, t] of opts) { const b = el('button', t); b.type = 'button'; b.setAttribute('aria-pressed', draft[key] === v); b.onclick = () => { draft[key] = v; buzz(8); drawList(); }; row.append(b); } return box; };
    $('cpOptions').replaceChildren(pick('Start from', 'start', [[301, '301'], [501, '501'], [701, '701']]), pick('Each match is first to', 'legs', [[1, '1 leg'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]), ...(draft.kind === 'league' ? [pick('Play each other', 'twice', [[false, 'Once'], [true, 'Twice']])] : []), pick('Checkouts checked by camera', 'verify', [[false, 'Not needed'], [true, 'Required']]));
  }
  $('cpNew').onclick = () => { buzz(8); if (!loggedIn()) return go('home'); if (!isPro()) return openPro('501 leagues and knockouts come with Pro.'); making = true; draw(); $('main').scrollTo(0, 0); };
  $('cpCancel').onclick = () => { making = false; draw(); }; $('cpKind').onclick = e => { const b = e.target.closest('button'); if (b) { draft.kind = b.dataset.kind; buzz(8); drawList(); } };
  $('cpForm').onsubmit = async e => { e.preventDefault(); const r = await act('comp/new', { ...draft, name: $('cpName').value }); if (r) { making = false; $('cpName').value = ''; openComp(r.code); } };
  $('cpJoin').onsubmit = e => { e.preventDefault(); const c = $('cpCode').value.trim(); if (c) { document.activeElement?.blur(); join(c); } };
  async function join(c) { if (!loggedIn()) { wanted = c; return go('home'); } try { const r = await call('comp/join', { code: c }); $('cpCode').value = ''; toast("You're in"); openComp(r.code); } catch (e) { if (e.status === 402) { wanted = c; openPro(e.message + ' Everyone playing needs it.'); } else toast(e.message, 4500); } }
  async function openComp(c) { code = c; C = null; tab = 'main'; go('comp'); await refresh(); }

  /* ---- one competition ---- */
  const score = f => f.how === 'bye' ? 'Bye' : f.how === 'void' ? 'Not played' : f.how ? `${f.la} - ${f.lb}` : 'v';
  function drawOne() {
    $('cBody').hidden = !C; if (!C) { $('cName').textContent = 'Loading…'; $('cRules').textContent = ''; return; }
    const open = C.state === 'open', cup = C.kind === 'cup', mine = C.fixtures.filter(f => f.me && !f.how && f.a && f.b); $('cName').textContent = C.name; $('cRules').textContent = `${kind(C)}, ${rules(C)}${cup ? '' : C.twice ? ', play everyone twice' : ''}${C.verify ? '. Checkouts are checked by camera' : ''}`;
    $('cChamp').hidden = C.state !== 'done'; $('cChampName').textContent = C.won ? 'You won it!' : C.champ ?? ''; $('cChampSay').textContent = C.won ? `Champion of ${C.name}` : `wins ${C.name}`;
    $('cOpen').hidden = !open; $('cCode').textContent = C.code; $('cStart').hidden = !C.own; $('cStart').disabled = C.players.length < 2; $('cStart').textContent = cup ? 'Make the draw' : 'Start the league'; $('cWait').textContent = C.own ? C.players.length < 2 ? 'Invite someone to get going.' : `${plural(C.players.length, 'player')} in. Nobody can join once you start.` : 'Waiting for the organiser to start.';
    $('cPlayers').replaceChildren(...(open ? C.players : []).map(p => { const li = el('li'); li.append(el('span', p.id === C.me ? `${p.name} (you)` : p.name, 'botname')); if (C.own && p.id !== C.me) { const x = el('button', '', 'off'); x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.setAttribute('aria-label', `Remove ${p.name}`); x.onclick = async () => { if (await ask(`Remove ${p.name}?`, 'Remove')) act('comp/remove', { code: C.code, id: p.id }); }; li.append(x); } return li; }));
    $('cMine').hidden = !mine.length; $('cMineList').replaceChildren(...mine.map(f => card({ ...f, compName: C.name })));
    $('cTabs').hidden = open; for (const b of $('cTabs').children) { b.setAttribute('aria-pressed', b.dataset.tab === tab); if (b.dataset.tab === 'main') b.textContent = cup ? 'Bracket' : 'Table'; }
    $('cTable').hidden = open || cup || tab !== 'main'; $('cBracket').hidden = open || !cup || tab !== 'main'; $('cFixtures').hidden = open || tab !== 'all';
    if (C.table) $('cRows').replaceChildren(...C.table.map((r, i) => { const tr = el('tr', '', (r.id === C.me ? 'me' : '') + (r.gone ? ' gone' : '')); tr.append(el('td', i + 1), el('th', r.name), el('td', r.p), el('td', r.w), el('td', r.l), el('td', (r.f - r.a > 0 ? '+' : '') + (r.f - r.a)), el('td', r.pts)); return tr; }));
    if (cup && !open) { const rounds = Math.max(...C.fixtures.map(f => f.round)) + 1; $('cBracket').replaceChildren(...Array.from({ length: rounds }, (_, r) => { const col = el('div', '', 'round'), F = C.fixtures.filter(f => f.round === r); col.append(el('h3', F.length === 1 ? 'Final' : F.length === 2 ? 'Semi-finals' : F.length === 4 ? 'Quarter-finals' : `Last ${F.length * 2}`)); const box = el('div');
      for (const f of F) { const m = el('div', '', 'tie' + (f.me && !f.how ? ' mine' : '')); for (const s of ['a', 'b']) { const p = el('p', '', f.how && f.winner === f[s] ? 'won' : f.how ? 'lost' : ''); p.append(el('span', f[s] ? f[s] === C.me ? 'You' : f[s + 'n'] : f.how === 'bye' ? 'Bye' : 'To be decided'), el('b', f.how && f.how !== 'bye' && f[s] ? f['l' + s] : '')); m.append(p); } box.append(m); } col.append(box); return col; })); }
    if (!open) { const byRound = {}; for (const f of C.fixtures) if (f.how !== 'bye') (byRound[f.round] ??= []).push(f); $('cFixtures').replaceChildren(...Object.values(byRound).map(F => { const s = el('div'); s.append(el('h3', cup ? roundName(F[0]) + (F.length > 1 ? 's' : '') : roundName(F[0]))); for (const f of F) { const p = el(C.own && !f.how && f.a && f.b ? 'button' : 'p', '', 'fix' + (f.me ? ' mine' : '')); p.append(el('span', f.an ?? 'To be decided', f.how && f.winner === f.a ? 'won' : ''), el('b', score(f)), el('span', f.bn ?? 'To be decided', f.how && f.winner === f.b ? 'won' : '')); if (f.how === 'walkover') p.append(el('small', 'Walkover')); if (p.tagName === 'BUTTON') p.onclick = () => award(f); s.append(p); } return s; })); }
    $('cOrg').textContent = C.own && C.state === 'on' ? 'As organiser, tap a match under Fixtures to award it if somebody never turns up.' : ''; $('cLeave').hidden = C.state === 'done'; $('cDelete').hidden = !C.own;
  }
  let giving = null; function award(f) { giving = f; $('awardA').textContent = f.an; $('awardB').textContent = f.bn; $('award').showModal(); }
  for (const s of ['A', 'B']) $('award' + s).onclick = () => { const f = giving; $('award').close(); act('comp/award', { fixture: f.id, id: f[s.toLowerCase()] }, `${f[s.toLowerCase() + 'n']} gets the win`); }; $('awardNo').onclick = () => $('award').close();
  $('cTabs').onclick = e => { const b = e.target.closest('button'); if (b) { tab = b.dataset.tab; buzz(8); draw(); } };
  $('cInvite').onclick = () => share(`Join my 501 ${C.kind === 'cup' ? 'knockout' : 'league'}, ${C.name}, on The Oche. Code ${C.code}`, `${site}/?comp=${C.code}`);
  $('cStart').onclick = async () => { if (await ask(`Start with ${plural(C.players.length, 'player')}? Nobody else can join after this.`, 'Start')) { buzz(30); act('comp/start', { code: C.code }); } };
  $('cLeave').onclick = async () => { if (await ask(C.state === 'on' ? "Leave for good? You'll lose every match you have left." : 'Leave this one?', 'Leave', 'Stay')) { const c = C.code; code = C = null; try { await call('comp/leave', { code: c }); } catch (e) { toast(e.message); } go('comps'); } };
  $('cDelete').onclick = async () => { if (await ask(`Delete ${C.name} for everyone? All its results go too.`, 'Delete')) { const c = C.code; code = C = null; try { await call('comp/delete', { code: c }); } catch (e) { toast(e.message); } go('comps'); } };
  $('cBack').onclick = () => { code = C = null; go('comps'); }; $('cpBack').onclick = () => go('games');

  const draw = () => view() === 'comp' ? drawOne() : drawList();
  return { draw, refresh, homeMatches, join, open: openComp, count: () => invites().length, todo: () => all.comps.reduce((n, c) => n + (c.state === 'on' ? c.todo : 0), 0), resume: () => { const w = wanted; wanted = null; if (w && loggedIn() && isPro()) join(w); return !!w; } };
}
