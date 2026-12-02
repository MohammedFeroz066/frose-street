import type { ServerResponse } from 'node:http';

const sseSubscribers = new Map<string, Set<ServerResponse>>();

export function addPublicOrderSubscriber(trackingToken: string, res: ServerResponse): () => void {
  const key = String(trackingToken).trim();
  let set = sseSubscribers.get(key);
  if (!set) {
    set = new Set();
    sseSubscribers.set(key, set);
  }
  set.add(res);

  return () => {
    const cur = sseSubscribers.get(key);
    if (!cur) return;
    cur.delete(res);
    if (cur.size === 0) sseSubscribers.delete(key);
  };
}

export function broadcastPublicOrderUpdate(trackingToken: string | null | undefined, payload: unknown): void {
  if (!trackingToken) return;
  const set = sseSubscribers.get(String(trackingToken).trim());
  if (!set || set.size === 0) return;

  const data = `event: order_update\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(set)) {
    try {
      res.write(data);
    } catch {
      set.delete(res);
    }
  }
}
