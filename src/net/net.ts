/**
 * Transport to the race server. Tries a WebSocket first; if no server is
 * reachable it falls back to an in-browser host running the same Room logic
 * (so you can still practise solo when offline).
 */
import type { C2S, S2C } from '../shared/protocol';
import { Room } from '../shared/room';

export interface Net {
  readonly online: boolean;
  id: string;
  send(msg: C2S): void;
  onMessage: (msg: S2C) => void;
  onDisconnect: () => void;
  serverNow(): number;
  readonly rtt: number;
}

class WsNet implements Net {
  readonly online = true;
  id = '';
  onMessage: (msg: S2C) => void = () => {};
  onDisconnect: () => void = () => {};
  rtt = 0;
  private offset = 0;
  private samples: { rtt: number; offset: number }[] = [];
  private pingTimer = 0;

  constructor(private ws: WebSocket) {
    ws.onmessage = (ev) => {
      let msg: S2C;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.id = msg.id;
        this.offset = msg.serverTime - Date.now();
      } else if (msg.type === 'pong') {
        this.onPong(msg.c, msg.s);
        return;
      }
      this.onMessage(msg);
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      this.onDisconnect();
    };
    this.pingTimer = window.setInterval(() => this.ping(), 2000);
    for (let i = 0; i < 4; i++) setTimeout(() => this.ping(), 150 * i);
  }

  private ping() {
    this.send({ type: 'ping', c: Date.now() });
  }

  private onPong(c: number, s: number) {
    const now = Date.now();
    const rtt = now - c;
    this.samples.push({ rtt, offset: s + rtt / 2 - now });
    if (this.samples.length > 12) this.samples.shift();
    // trust the lowest-latency samples most
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 4);
    const target = best.reduce((a, b) => a + b.offset, 0) / best.length;
    // slew (don't jump) once initialised to keep interpolation smooth
    this.offset = this.samples.length < 3 ? target : this.offset + (target - this.offset) * 0.25;
    this.rtt = best[0].rtt;
  }

  send(msg: C2S) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  serverNow() {
    return Date.now() + this.offset;
  }
}

/** In-browser host: a single local room for solo practice when no server is reachable. */
class LocalNet implements Net {
  readonly online = false;
  id = 'me';
  rtt = 0;
  onMessage: (msg: S2C) => void = () => {};
  onDisconnect: () => void = () => {};
  private room: Room | null = null;
  private timer = 0;

  constructor() {
    queueMicrotask(() => this.deliver({ type: 'welcome', id: this.id, serverTime: Date.now() }));
  }

  private deliver(msg: S2C) {
    queueMicrotask(() => this.onMessage(msg));
  }

  send(msg: C2S) {
    switch (msg.type) {
      case 'create': {
        this.close();
        const room = new Room(`PAPER-${10 + Math.floor(Math.random() * 90)}`, {
          send: (_to, m) => this.deliver(m),
          now: () => Date.now(),
        }, msg.map, msg.laps);
        this.room = room;
        room.addPlayer(this.id, msg.name, msg.color);
        this.timer = window.setInterval(() => room.tick(), 50);
        break;
      }
      case 'join':
        this.deliver({ type: 'error', message: "Can't reach the race server — you can still race solo offline." });
        break;
      case 'leave':
        this.close();
        this.deliver({ type: 'left' });
        break;
      case 'ping':
        this.deliver({ type: 'pong', c: msg.c, s: Date.now() });
        break;
      default:
        this.room?.handle(this.id, msg);
    }
  }

  private close() {
    clearInterval(this.timer);
    if (this.room) this.room.removeMember(this.id, true);
    this.room = null;
  }

  serverNow() {
    return Date.now();
  }
}

export function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws`;
}

export function connect(timeoutMs = 4000): Promise<Net> {
  return new Promise((resolve) => {
    let done = false;
    const fallback = () => {
      if (done) return;
      done = true;
      resolve(new LocalNet());
    };
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl());
    } catch {
      fallback();
      return;
    }
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      fallback();
    }, timeoutMs);
    ws.onerror = () => {
      clearTimeout(timer);
      fallback();
    };
    ws.onopen = () => {
      if (done) return;
      const net = new WsNet(ws);
      // wait for the welcome so we know our id
      const prev = net.onMessage;
      net.onMessage = (m) => {
        if (m.type === 'welcome' && !done) {
          done = true;
          clearTimeout(timer);
          net.onMessage = prev;
          resolve(net);
        }
      };
    };
  });
}

export function offlineNet(): Net {
  return new LocalNet();
}
