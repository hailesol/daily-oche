// Joins a second phone, tablet or webcam to a game as its camera. Only where the darts landed passes through, never a picture, and nothing is kept.
import { DurableObject } from 'cloudflare:workers';
const LAST = 12 * 3600_000, JOIN = 15 * 60_000, key = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
export class Link extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.pace = new Map(); ctx.blockConcurrencyWhile(async () => { this.K = await ctx.storage.get('k') ?? null; }); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); }
  async open() { if (this.K) return null; this.K = { game: key(), eye: null, at: Date.now() }; await this.ctx.storage.put('k', this.K); await this.ctx.storage.setAlarm(Date.now() + LAST); return this.K.game; }
  async claim() { if (!this.K || this.K.eye || Date.now() - this.K.at > JOIN) return null; this.K.eye = key(); await this.ctx.storage.put('k', this.K); return this.K.eye; } // a code works for one camera
  async fetch(req) {
    const k = new URL(req.url).searchParams.get('key'), who = k && k === this.K?.game ? 'game' : k && k === this.K?.eye ? 'eye' : null; if (!who) return new Response('No entry', { status: 403 });
    for (const w of this.ctx.getWebSockets(who)) try { w.close(1000, 'replaced'); } catch {}
    const [mine, theirs] = Object.values(new WebSocketPair()); this.ctx.acceptWebSocket(theirs, [who]); this.tell(); return new Response(null, { status: 101, webSocket: mine });
  }
  tell(skip) { const on = t => this.ctx.getWebSockets(t).some(w => w !== skip && w.readyState === 1); for (const w of this.ctx.getWebSockets()) if (w !== skip) try { w.send(JSON.stringify({ t: 'here', game: on('game'), eye: on('eye') })); } catch {} }
  webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 800) return; const who = this.ctx.getTags(ws)[0], now = Date.now(), p = (this.pace.get(who) ?? []).filter(t => now - t < 5000); p.push(now); this.pace.set(who, p); if (p.length > 60) return;
    let d; try { d = JSON.parse(raw); } catch { return; } if (who === 'eye' ? !['board', 'found', 'lost', 'trouble'].includes(d?.t) : !['show', 'again', 'stop'].includes(d?.t)) return;
    for (const w of this.ctx.getWebSockets(who === 'eye' ? 'game' : 'eye')) try { w.send(raw); } catch {}
  }
  webSocketClose(ws) { try { ws.close(1000); } catch {} this.tell(ws); }
  webSocketError(ws) { this.tell(ws); }
  async alarm() { for (const w of this.ctx.getWebSockets()) try { w.close(1000, 'over'); } catch {} this.K = null; await this.ctx.storage.deleteAll(); }
}
