// Checks that a purchase really came from Apple. Apple signs each one, and its certificates must lead back to Apple's own root.
import { X509Certificate } from 'node:crypto';
const ROOT = '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79'; // Apple Root CA G3, SHA-256
const LEAF = '060a2a864886f76364060b01', MIDDLE = '060a2a864886f76364060201'; // Apple's markers for App Store signing certificates
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const text = s => new TextDecoder().decode(bytes(s)), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export async function fromApple(jws, root = ROOT) {
  const [h, p, s, extra] = String(jws).split('.');
  if (!s || extra !== undefined) throw new Error('not a signed message');
  const head = JSON.parse(text(h)), body = JSON.parse(text(p));
  if (head.alg !== 'ES256' || head.x5c?.length !== 3) throw new Error('unexpected signature type');
  const [leaf, middle, top] = head.x5c.map(c => new X509Certificate(bytes(c)));
  if (top.fingerprint256 !== root) throw new Error('not from Apple');
  if (!middle.ca || !middle.verify(top.publicKey) || !leaf.verify(middle.publicKey)) throw new Error('broken certificate chain');
  if (!hex(leaf.raw).includes(LEAF) || !hex(middle.raw).includes(MIDDLE)) throw new Error('wrong kind of certificate');
  const at = Number(body.signedDate) || Date.now();
  if (at > Date.now() + 3e5) throw new Error('signed in the future');
  for (const c of [leaf, middle, top]) if (at < Date.parse(c.validFrom) || at > Date.parse(c.validTo)) throw new Error('certificate out of date');
  const key = await crypto.subtle.importKey('spki', leaf.publicKey.export({ type: 'spki', format: 'der' }), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(s), new TextEncoder().encode(h + '.' + p))) throw new Error('bad signature');
  return body;
}
