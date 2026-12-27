import type http from "node:http";

type Client = {
  userId: string;
  institutionId: string;
  tokenHash: string;
  res: http.ServerResponse;
};

const clientsByInst = new Map<string, Set<Client>>();
const offlineOverride = new Set<string>();

function getSet(institutionId: string) {
  let set = clientsByInst.get(institutionId);
  if (!set) {
    set = new Set();
    clientsByInst.set(institutionId, set);
  }
  return set;
}

export function markUserOnline(userId: string) {
  offlineOverride.delete(userId);
}

export function markUserOffline(userId: string) {
  offlineOverride.add(userId);
}

export function isUserMarkedOffline(userId: string) {
  return offlineOverride.has(userId);
}

export function getConnectedUserIds(institutionId: string) {
  const out = new Set<string>();
  const set = clientsByInst.get(institutionId);
  if (!set) return out;
  for (const c of set) out.add(c.userId);
  return out;
}

export function hasConnectedClients(institutionId: string, userId: string) {
  const set = clientsByInst.get(institutionId);
  if (!set) return false;
  for (const c of set) {
    if (c.userId === userId) return true;
  }
  return false;
}

export function disconnectUserSession(
  institutionId: string,
  userId: string,
  tokenHash?: string,
) {
  const set = clientsByInst.get(institutionId);
  if (!set) return;
  for (const c of Array.from(set)) {
    if (c.userId === userId && (!tokenHash || c.tokenHash === tokenHash)) {
      set.delete(c);
      try {
        c.res.end();
      } catch {
        // Ignore closed socket
      }
    }
  }
}

export function broadcastPresence(
  institutionId: string,
  detail: { userId?: string; event?: string } = {},
) {
  const set = clientsByInst.get(institutionId);
  if (!set || !set.size) return;
  const payload = JSON.stringify({
    at: new Date().toISOString(),
    onlineIds: Array.from(getConnectedUserIds(institutionId)),
    ...detail,
  });
  const frame = `event: presence\ndata: ${payload}\n\n`;
  for (const c of Array.from(set)) {
    try {
      c.res.write(frame);
    } catch {
      set.delete(c);
    }
  }
}

export function registerPresenceStream(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  institutionId: string,
  userId: string,
  tokenHash: string,
  onLastDisconnect?: () => Promise<void> | void,
) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const client: Client = { userId, institutionId, tokenHash, res };
  const set = getSet(institutionId);
  const wasConnected = hasConnectedClients(institutionId, userId);

  set.add(client);
  markUserOnline(userId);

  // Send immediate connection frame
  res.write(
    `event: presence\ndata: ${JSON.stringify({
      event: "connected",
      userId,
      at: new Date().toISOString(),
    })}\n\n`,
  );

  // Broadcast immediately if this user just came online
  if (!wasConnected) {
    broadcastPresence(institutionId, { userId, event: "online" });
  }

  // Keep-alive ping every 20s so proxies/browsers never drop idle SSE
  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(heartbeat);
      set.delete(client);
    }
  }, 20000);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    set.delete(client);
    if (!hasConnectedClients(institutionId, userId)) {
      markUserOffline(userId);
      if (onLastDisconnect) {
        Promise.resolve(onLastDisconnect()).catch(() => {});
      }
      broadcastPresence(institutionId, { userId, event: "offline" });
    }
  };

  res.on("close", cleanup);
  res.on("error", cleanup);
  req.on("error", cleanup);
}
