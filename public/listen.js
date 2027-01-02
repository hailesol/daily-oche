// Scoring by voice. The phone's own speech recognition turns talking into words; this turns the words into a score.
import { onTalk, usesMic } from './ref.js';
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SAME = { oh: 'zero', o: 'zero', won: 'one', to: 'two', too: 'two', tree: 'three', free: 'three', for: 'four', fore: 'four', ate: 'eight', tenn: 'ten', tonne: 'ton', tun: 'ton', tons: 'ton', tun80: 'ton 80', triple: 'treble', trebles: 'treble', trouble: 'treble', tops: 'double twenty', bullseye: 'bull', bulls: 'bull', buster: 'bust', busted: 'bust', nought: 'zero', nil: 'zero', nothing: 'zero', none: 'zero', missed: 'miss' };
const FILLER = new Set('a an and er um erm uh so okay ok yeah yes right that thats is was its it i ive we score scored scores s ve please mate total scoring just got hit make makes made of then now'.split(' '));
const words = t => t.toLowerCase().replace(/bull'?s[ -]eye/g, 'bull').replace(/one[ -]?hundred|a hundred/g, '100').replace(/(\d)([a-z])/g, '$1 $2').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).flatMap(w => (SAME[w] ?? w).split(' '));
function number(ws) { // "one hundred and forty", "ton forty", "one forty", "100 40", "140". Null unless every word belongs.
  ws = ws.filter(w => !FILLER.has(w)); if (!ws.length) return null; let n = 0, last = Infinity, any = false;
  if (ws[0] === 'maximum' && ws.length === 1) return 180;
  const v = ws.map(w => /^\d+$/.test(w) ? +w : w === 'hundred' || w === 'ton' ? 100 : TENS[w] ?? (ONES.includes(w) ? ONES.indexOf(w) : NaN)); if (v.some(Number.isNaN)) return null;
  if (v.length > 1 && v[0] === 1 && (v[1] === 100 || v[1] >= 10 && v[1] < 100)) { if (v[1] === 100) v.shift(); else v[0] = 100; } // "one forty"
  for (const x of v) { const size = x >= 100 ? 100 : x >= 20 && x % 10 === 0 ? 10 : 1; if (any && !(last === 100 && x < 100 || last === 10 && x > 0 && x < 10)) return null; n += x; last = size; any = true; } return n;
}
function darts(ws) { // "treble twenty, treble twenty, single five"
  ws = ws.filter(w => !FILLER.has(w)); const out = []; let i = 0;
  while (i < ws.length) { if (ws[i] === 'bull') { out.push([1, 50]); i++; continue; } if (ws[i] === 'miss') { out.push([1, 0]); i++; continue; } if (ws[i] === 'outer' && ws[i + 1] === 'bull') { out.push([1, 25]); i += 2; continue; }
    const m = { single: 1, double: 2, treble: 3 }[ws[i]]; if (!m) return null; let j = i + 1; while (j < ws.length && !['single', 'double', 'treble', 'bull', 'outer', 'miss'].includes(ws[j])) j++; const n = number(ws.slice(i + 1, j)); if (!(n >= 1 && n <= 20 || n === 25 && m < 3)) return null; out.push([m, n]); i = j; }
  return out.length && out.length < 4 ? out : null;
}
export function understand(text) { // what was said, as something a game can act on, or null
  const ws = words(text), s = ws.join(' '), bare = ws.filter(w => !FILLER.has(w)).join(' '), has = (...l) => l.some(x => new RegExp(`^(${x})$`).test(bare) || new RegExp(`^(${x})$`).test(s)); if (!ws.length) return null;
  { if (has('undo( last| score)?', 'take( that| it)? back', 'go back', 'scratch that', 'scratch', 'wrong')) return { t: 'undo' }; if (has('bust( bust)?')) return { t: 'bust' }; if (has('no score')) return { t: 'score', n: 0, darts: [] }; if (has('check out', 'checkout', 'checked out', 'game shot')) return { t: 'out' }; if (has('end turn', 'next player', 'finished', 'done')) return { t: 'end' }; }
  const d = darts(ws); if (d) return { t: 'score', n: d.reduce((a, [m, n]) => a + m * n, 0), darts: d };
  const used = ws.filter(w => !['dart', 'darts', 'in'].includes(w)), n = number(used); return n === null ? null : { t: 'score', n };
}

const bridge = window.webkit?.messageHandlers?.oche, Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
export function listener({ heard, show, toast }) { // heard(what, text) gives true once it has used the words
  let on = false, rec = null, live = false, quiet = false, t = 0, again = 0, quick = 0, began = 0;
  const can = () => !!(bridge || Rec);
  function got(text, final) { if (!on || quiet || !text.trim()) return; show(true, text.trim()); clearTimeout(t); t = setTimeout(() => use(text.trim()), final ? 120 : 850); } // wait for the end: "one hundred" may be about to become 140
  function use(text) { if (!on || quiet) return; const w = understand(text); if (w && heard(w, text)) { show(true, ''); restart(); } else { clearTimeout(t); t = setTimeout(() => { if (on) { show(true, ''); restart(); } }, 1500); } }
  const restart = () => { if (!live) return; if (bridge) { bridge.postMessage({ what: 'listen', on: true }).catch(() => {}); } else try { rec.abort(); } catch {} };
  function begin() {
    clearTimeout(again); if (!on || quiet || live || document.hidden) return;
    if (bridge) { live = true; return void bridge.postMessage({ what: 'listen', on: true }).then(r => { if (on && r?.ok === false) fail(r.why || 'not-allowed'); }, () => fail('not-allowed')); }
    rec = new Rec(); const me = rec; rec.lang = 'en-GB'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1; began = Date.now();
    me.onresult = e => { if (me !== rec) return; let s = '', f = true; for (let i = 0; i < e.results.length; i++) { s += ' ' + e.results[i][0].transcript; f = f && e.results[i].isFinal; } got(s, f); };
    me.onerror = e => { if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error)) fail(e.error); };
    me.onend = () => { if (me !== rec) return; live = false; if (!on || quiet) return; quick = Date.now() - began < 700 ? quick + 1 : 0; if (quick > 8) return fail('stopped'); again = setTimeout(begin, 120 + quick * 250); };
    try { rec.start(); live = true; } catch { live = false; again = setTimeout(begin, 500); }
  }
  function end() { clearTimeout(t); clearTimeout(again); live = false; if (bridge) return void bridge.postMessage({ what: 'listen', on: false }).catch(() => {}); const r = rec; rec = null; try { r?.abort(); } catch {} }
  function fail(why) { stop(); toast({ 'service-not-allowed': 'Your phone blocked speech recognition. On iPhone, turn on Dictation in Settings, General, Keyboard.', 'audio-capture': "No microphone was found, or something else is using it.", 'language-not-supported': "This browser can't understand English speech. Try Safari or Chrome.", stopped: 'The microphone keeps stopping. Tap it to try again.' }[why] || "Allow the microphone and speech recognition for this site in your phone's settings, then tap it again.", 6000); }
  function stop() { if (!on) return; on = false; end(); usesMic(false); show(false, ''); }
  function start() { if (!can()) return toast("This browser can't listen for scores. Try Safari or Chrome.", 5000); on = true; quick = 0; quiet = false; usesMic(true); show(true, ''); begin(); }
  onTalk(v => { if (v === quiet) return; quiet = v; if (!on) return; if (v) end(); else again = setTimeout(begin, 150); }); // deaf while the referee talks
  window.ocheHeard = (text, final) => got(text, final); window.ocheDeaf = why => { if (on) fail(why); };
  document.addEventListener('visibilitychange', () => { if (!on) return; if (document.hidden) end(); else again = setTimeout(begin, 300); });
  return { toggle: () => { if (on) stop(); else start(); return on; }, stop, on: () => on };
}
