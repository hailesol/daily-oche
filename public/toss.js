// Who starts a 501: a coin, or nearest the bull. This only draws it. The game on this phone (local.js) or the room decides.
import { HALF } from './rules.js';
export function tossScreen({ $, el, board, buzz }) {
  let key = '', T = null, timer = 0; const still = matchMedia('(prefers-reduced-motion:reduce)'), letter = n => [...n][0]?.toUpperCase() ?? '?', R = 88; // R: how much of the board shows, in mm
  const ring = (m, n, hit) => `<g class="mk${hit ? ' won' : ''}"><circle cx="${m[0]}" cy="${m[1]}" r="7.500"/><text x="${m[0]}" y="${m[1]}" dy=".35em">${letter(n).replace(/[<&]/g, '')}</text></g>`;
  function result() { $('tossSay').textContent = `${T.names[T.won]} ${T.how === 'coin' ? T.names.length > 2 ? 'is picked' : 'wins the toss' : 'is nearest'}`; $('tossWho').textContent = T.me === T.won ? 'You throw first' : `${T.names[T.won]} throws first`; $('coin').classList.add('done'); }
  function flip() {
    clearInterval(timer); const two = T.names.length === 2, c = $('coin'), f = c.children; f[0].textContent = letter(T.names[0]); f[1].textContent = letter(T.names[1]); c.className = ''; $('tossSay').textContent = two ? 'Up it goes…' : 'Picking…'; $('tossWho').textContent = '';
    const k = key, end = () => { clearInterval(timer); if (k !== key || !T) return; if (!two) f[0].textContent = letter(T.names[T.won]); c.className = two && T.won ? 'tails' : 'heads'; result(); buzz(30); };
    if (still.matches) return end(); void c.offsetWidth; c.className = two ? T.won ? 'spin tails' : 'spin heads' : 'spin heads'; if (!two) { let i = 0; timer = setInterval(() => f[0].textContent = letter(T.names[i++ % T.names.length]), 90); } setTimeout(end, 1750);
  }
  function draw(t) {
    T = t; const coin = t.how === 'coin', bull = t.how === 'bull'; $('tossPick').hidden = !!t.how; $('tossCoin').hidden = !coin; $('tossBull').hidden = !bull;
    const k = [t.id, t.how, t.round, t.won].join(), fresh = k !== key; key = k;
    if (!t.how) { $('tossWho').textContent = ''; $('tossSay').textContent = t.may ? '' : `${t.chooser} is choosing how to start.`; $('doCoin').hidden = $('doBull').hidden = !t.may; $('doCoin').textContent = t.names.length > 2 ? 'Pick at random' : 'Flip a coin'; $('tossNames').textContent = t.names.length > 2 ? `${t.names.length} players. The winner goes first, then the throw moves round each leg.` : `${t.names.join(' v ')}. The winner goes first, then the throw swaps each leg.`; return; }
    if (coin) { if (fresh) flip(); return; }
    clearInterval(timer); const ms = t.throws, done = t.won !== null;
    if (done) result(); else { $('tossWho').textContent = t.can >= 0 ? t.me === t.can ? 'Your dart' : `${t.names[t.can]}'s dart` : ''; $('tossSay').textContent = (t.again ? 'Too close to call. Throw again. ' : '') + (t.can >= 0 ? t.eye ? 'Throw one at the bull. The camera will see it.' : 'Throw one at the bull, then tap where it landed.' : t.level ? 'Too close to call.' : `Waiting for ${t.names.filter((_, i) => !ms[i]).join(' and ')}.`); }
    $('bullBoard').innerHTML = board([]).replace(/viewBox="[^"]*"/, `viewBox="${-R} ${-R} ${2 * R} ${2 * R}"`).replace(/role="img" aria-label="[^"]*"/, 'role="img" aria-label="The middle of the board"').replace('</svg>', ms.map((m, i) => m && Math.hypot(...m) < 170 ? ring(m.map(v => Math.max(-R + 9, Math.min(R - 9, v))), t.names[i], i === t.won) : '').join('') + '</svg>');
    $('bullBoard').classList.toggle('open', t.can >= 0); $('bullOff').hidden = t.can < 0;
    $('bullRows').replaceChildren(...t.names.map((n, i) => { const li = el('li', '', i === t.won ? 'won' : i === t.can ? 'now' : ''), m = ms[i]; li.append(el('span', n), el('b', m ? Math.hypot(...m) <= 6.35 ? 'Bull' : Math.hypot(...m) <= 15.9 ? '25' : Math.hypot(...m) >= 170 ? 'Miss' : `${Math.round(Math.hypot(...m))} mm` : '')); return li; }));
  }
  $('doCoin').onclick = () => { buzz(30); T?.pick('coin'); }; $('doBull').onclick = () => { buzz(15); T?.pick('bull'); };
  $('bullBoard').onclick = e => { if (!T || T.can < 0) return; const b = $('bullBoard').getBoundingClientRect(); buzz(20); T.mark([((e.clientX - b.left) / b.width * 2 - 1) * R, ((e.clientY - b.top) / b.height * 2 - 1) * R].map(v => Math.round(v * 10) / 10)); };
  $('bullOff').onclick = () => { buzz(15); T?.mark([HALF, 0]); };
  return { draw, off: () => { key = ''; T = null; clearInterval(timer); } };
}
