import "dotenv/config";
import http from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  Actor,
  actor,
  audit,
  db,
  digest,
  verify,
  permit,
  demo,
  throttle,
  config,
} from "../src/lib/db";
import { check, Problem } from "../src/lib/core";
import * as read from "../src/lib/read";
import { write } from "../src/lib/write";
import { audio } from "../src/lib/integrations/telephony";
import { pathFor } from "../src/lib/exports";
import { setLinePresence } from "../src/lib/ivr";
import {
  broadcastPresence,
  disconnectUserSession,
  markUserOffline,
  markUserOnline,
  registerPresenceStream,
} from "../src/lib/presence";

const DIST = path.resolve(process.cwd(), "dist");
const PORT = Number(process.env.PORT || 3210);
const HOST = process.env.HOST || "0.0.0.0";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wav": "audio/wav",
};

const ROUTE_RE =
  /^\/(login|dashboard|calling|ivr|calls\/(recent|history|[a-f0-9-]{36})|leads|follow-ups|analytics|team|integrations|help|exports|profile|(?:leads|follow-ups)\/[a-f0-9-]{36})$/;

function securityHeaders(res: http.ServerResponse) {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
}

function logSecurityEvent(
  event: string,
  meta: { requestId: string; status: number; path: string; method: string },
) {
  console.warn(
    JSON.stringify({
      type: "security_event",
      event,
      ...meta,
      at: new Date().toISOString(),
    }),
  );
}

function parseCookies(header = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function sendJson(
  res: http.ServerResponse,
  payload: unknown,
  status = 200,
  extraHeaders: Record<string, string | string[]> = {},
) {
  securityHeaders(res);
  res.statusCode = status;
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  res.end(JSON.stringify(payload));
}

function readBody(req: http.IncomingMessage, limit = 65536): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size >= limit) {
        req.destroy();
        reject(new Problem("Payload too large", 413));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handleGet(
  a: Actor,
  apiPath: string,
  q: read.Query,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  requestId: string,
) {
  const [root, id, op, extra] = apiPath.split("/");
  if (apiPath === "retention")
    return sendJson(res, {
      data: await (await import("../src/lib/retention")).preview(a),
      requestId,
    });
  if (apiPath === "me")
    return sendJson(res, { data: await read.me(a), requestId });
  if (root === "calling") {
    if (id === "contacts")
      return sendJson(res, {
        data: await read.callingContacts(a, q.q || ""),
        requestId,
      });
    if (id === "ivr")
      return sendJson(res, {
        data: await (await import("../src/lib/ivr")).getIvrOverview(a.institutionId),
        requestId,
      });
    return sendJson(res, { data: await read.callingWorkspace(a), requestId });
  }
  if (root === "dashboard")
    return sendJson(res, { data: await read.home(a, q), requestId });
  if (root === "analytics")
    return sendJson(res, { data: await read.reports(a, q), requestId });
  if (root === "search")
    return sendJson(res, { data: await read.search(a, q.q), requestId });
  if (root === "notifications")
    return sendJson(res, { data: await read.notifications(a), requestId });
  if (root === "team")
    return sendJson(res, { data: await read.team(a), requestId });
  if (root === "integrations")
    return sendJson(res, { data: await read.integrations(a), requestId });
  if (root === "leads") {
    const data = id ? await read.lead(a, z.uuid().parse(id)) : await read.leads(a, q);
    return sendJson(res, { data, requestId });
  }
  if (root === "follow-ups") {
    const data = id
      ? await db.followUp.findFirstOrThrow({
          where: { ...a.scope, id: z.uuid().parse(id) },
          include: { contact: true, employee: { select: { name: true } } },
        })
      : await read.followups(a, q);
    return sendJson(res, { data, requestId });
  }
  if (root === "transcription" && id === "jobs") {
    const data = await db.backgroundJob.findFirstOrThrow({
      where: {
        id: z.uuid().parse(op),
        userId: a.id,
        institutionId: a.institutionId,
        kind: "Transcript",
      },
    });
    return sendJson(res, { data, requestId });
  }
  if (root === "exports") {
    permit(a, "reports.export");
    const j = await db.backgroundJob.findFirstOrThrow({
      where: {
        id: z.uuid().parse(id),
        institutionId: a.institutionId,
        userId: a.id,
        kind: "Export",
      },
      include: { exportJob: true },
    });
    if (op !== "download") return sendJson(res, { data: j, requestId });
    check(
      j.status === "COMPLETED" &&
        j.exportJob &&
        j.exportJob.expires > new Date(),
      "Export unavailable",
      410,
    );
    if (j.exportJob.format === "zip") permit(a, "recordings.bulk_download");
    await audit(a, "Export downloaded", id);
    securityHeaders(res);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="campusline-${j.resource}.${j.exportJob.format}"`,
    );
    const stream = createReadStream(pathFor(id));
    stream.on("error", () => {
      if (!res.headersSent) {
        sendJson(res, { error: "Export unavailable", requestId }, 404);
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
    return;
  }
  if (root === "calls") {
    permit(a, "calls.read");
    if (!id) return sendJson(res, { data: await read.calls(a, q), requestId });
    z.uuid().parse(id);
    if (op === "recording" && extra) {
      const download = extra === "download";
      permit(a, download ? "recordings.download" : "recordings.play");
      const r = await db.recording.findFirstOrThrow({
        where: { call: { ...a.scope, id }, institutionId: a.institutionId },
      });
      const bytes = await audio(r);
      const size = bytes.length;
      const range = req.headers.range;
      let start = 0;
      let end = size - 1;
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(range);
        check(m && (m[1] || m[2]), "Invalid range", 416);
        start = m[1] ? Number(m[1]) : Math.max(size - Number(m[2]), 0);
        end = m[1] && m[2] ? Math.min(end, Number(m[2])) : end;
        check(start <= end, "Invalid range", 416);
      }
      await audit(
        a,
        download ? "Recording downloaded" : "Recording played",
        id,
      );
      securityHeaders(res);
      res.statusCode = range ? 206 : 200;
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Request-Id", requestId);
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Content-Length", String(end - start + 1));
      if (range) res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      if (download)
        res.setHeader("Content-Disposition", `attachment; filename="${id}.wav"`);
      res.end(bytes.subarray(start, end + 1));
      return;
    }
    const d = await read.detail(a, id);
    if (op === "transcript" || op === "insights") permit(a, "transcripts.read");
    if (op === "transcript" && extra === "download") {
      permit(a, "transcripts.export");
      const t = d.transcripts.find(
        (x) => x.id === q.version && x.status === "COMPLETED",
      );
      check(t, "Transcript unavailable", 404);
      await audit(a, "Transcript exported", id);
      securityHeaders(res);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Request-Id", requestId);
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="transcript-v${t.version}.txt"`,
      );
      res.end(t.text);
      return;
    }
    const data =
      op === "activity"
        ? d.events
        : op === "transcript"
          ? d.transcripts
          : op === "insights"
            ? d.insights
            : op === "recording"
              ? d.recording
              : d;
    return sendJson(res, { data, requestId });
  }
  throw new Problem("Unknown resource", 404);
}

async function handleApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
) {
  const apiPath = url.pathname.replace(/^\/api\/?/, "");
  const requestId = randomUUID();
  res.setHeader("X-Request-Id", requestId);

  try {
    if (apiPath === "health") return sendJson(res, { data: { ok: true }, requestId });
    if (apiPath === "config") return sendJson(res, { data: { demo }, requestId });

    const env = config();
    if (apiPath.startsWith("health/")) {
      if (apiPath === "health/worker") {
        check(
          await db.heartbeat.count({
            where: { updatedAt: { gte: new Date(Date.now() - 60000) } },
          }),
          "Worker unavailable",
          503,
        );
      } else if (apiPath === "health/database") {
        await db.ping();
      } else if (apiPath === "health/integrations") {
        return sendJson(res, {
          data: { configured: demo, mode: demo ? "demo" : "incomplete" },
          requestId,
        });
      } else {
        throw new Problem("Not found", 404);
      }
      return sendJson(res, { data: { ok: true }, requestId });
    }

    if (apiPath === "webhooks/myoperator") {
      throw new Problem("Webhook authentication unavailable", 401);
    }

    const cookies = parseCookies(req.headers.cookie);
    const token = digest(cookies.campus || "");
    const method = req.method || "GET";
    let body: unknown = {};

    if (method !== "GET" && method !== "HEAD") {
      const origin = req.headers.origin;
      const contentType = req.headers["content-type"] || "";
      check(
        origin === env.APP_URL && contentType.startsWith("application/json"),
        "Invalid request origin",
      );
      check(
        Number(req.headers["content-length"] || 0) < 65536,
        "Payload too large",
        413,
      );
      const raw = await readBody(req);
      body = JSON.parse(raw || "{}");
    }

    if (apiPath === "login" && method === "POST") {
      const { email, password } = z
        .object({
          email: z.email().toLowerCase(),
          password: z.string().max(128),
        })
        .parse(body);
      await Promise.all([
        throttle("login:" + email, 12),
        throttle("login", 100),
      ]);
      const u = await db.user.findFirst({
        where: { email, active: true, institution: { demo } },
        include: { userRole: { include: { role: true } } },
      });
      const valid = await verify(
        password,
        u?.hash || "missing:" + "0".repeat(128),
      );
      check(u && valid, "Invalid email or password", 401);
      const roleName = u.userRole?.role.name || "STAFF";
      const isManagerOrAdmin = [
        "SUPER_ADMIN",
        "INSTITUTION_ADMIN",
        "MANAGER",
      ].includes(roleName);
      const home = isManagerOrAdmin ? "/dashboard" : "/calling";
      const key = randomBytes(36).toString("hex");
      await db.session.create({
        data: {
          userId: u.id,
          token: digest(key),
          expires: new Date(Date.now() + 28800000),
        },
      });
      markUserOnline(u.id);
      await setLinePresence(u.institutionId, u.id, "Free");
      broadcastPresence(u.institutionId, { userId: u.id, event: "login" });
      const cookieFlags = [
        `campus=${encodeURIComponent(key)}`,
        "HttpOnly",
        "SameSite=Strict",
        "Max-Age=28800",
        "Path=/",
        ...(!demo ? ["Secure"] : []),
      ].join("; ");
      return sendJson(
        res,
        { data: { ok: true, role: roleName, home }, requestId },
        200,
        {
          "Set-Cookie": cookieFlags,
        },
      );
    }

    if (apiPath === "logout" && method === "POST") {
      const existing = await db.session.findFirst({
        where: { token },
        include: { user: { select: { id: true, institutionId: true } } },
      });
      await db.session.deleteMany({ where: { token } });
      if (existing) {
        // Also clear all other stale sessions for this user so logout always reflects immediately
        await db.session.deleteMany({ where: { userId: existing.user.id } });
        markUserOffline(existing.user.id);
        disconnectUserSession(existing.user.institutionId, existing.user.id);
        await setLinePresence(
          existing.user.institutionId,
          existing.user.id,
          "Offline",
        );
        broadcastPresence(existing.user.institutionId, {
          userId: existing.user.id,
          event: "logout",
        });
      }
      return sendJson(res, { data: true, requestId }, 200, {
        "Set-Cookie": "campus=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/",
      });
    }

    const session = await db.session.findFirst({
      where: { token, expires: { gt: new Date() } },
    });
    check(session, "Sign in to continue", 401);
    const a = await actor(session.userId);
    await throttle(a.id, 360);

    const q = z
      .record(z.string(), z.string().max(300))
      .parse(Object.fromEntries(url.searchParams));

    if (method === "GET" && apiPath === "presence/stream") {
      registerPresenceStream(
        req,
        res,
        a.institutionId,
        a.id,
        token,
        () => setLinePresence(a.institutionId, a.id, "Offline"),
      );
      return;
    }

    if (method === "GET") {
      await handleGet(a, apiPath, q, req, res, requestId);
      return;
    }

    const data = await write(a, apiPath, method, body);
    if (
      apiPath.startsWith("calling/") ||
      apiPath === "calls/initiate" ||
      /^calls\/[^/]+\/complete$/.test(apiPath)
    ) {
      broadcastPresence(a.institutionId, { userId: a.id, event: apiPath });
    }
    sendJson(res, { data: data ?? null, requestId });
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? e.code : null;
    const issue =
      e instanceof Problem
        ? e
        : e instanceof z.ZodError
          ? new Problem(
              "Check " +
                (e.issues[0]?.path.join(".") || "input") +
                " · " +
                e.issues[0].message,
              422,
            )
          : e instanceof SyntaxError
            ? new Problem("Invalid JSON")
            : code === "P2025"
              ? new Problem("Record not found", 404)
              : code === "P2002" || code === "P2034"
                ? new Problem(
                    "Duplicate or conflicting update. Refresh and try again.",
                    409,
                  )
                : new Problem("Service unavailable. Try again later.", 503);
    if (issue.code === 401 || issue.code === 403 || issue.code === 429) {
      const event =
        apiPath === "login" && issue.code === 401
          ? "auth_login_failed"
          : issue.code === 401
            ? "auth_unauthenticated"
            : issue.code === 403
              ? "authz_denied"
              : "rate_limited";
      logSecurityEvent(event, {
        requestId,
        status: issue.code,
        path: url.pathname,
        method: req.method || "GET",
      });
    } else if (issue.code >= 500) {
      console.error(
        JSON.stringify({
          requestId,
          status: issue.code,
          code: typeof code === "string" ? code : undefined,
        }),
      );
    }
    sendJson(res, { error: issue.message, requestId }, issue.code);
  }
}

function serveStatic(res: http.ServerResponse, filePath: string, immutable = false) {
  const ext = path.extname(filePath).toLowerCase();
  securityHeaders(res);
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  res.setHeader(
    "Cache-Control",
    immutable ? "public, max-age=31536000, immutable" : "no-cache",
  );
  const stream = createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not found");
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (url.pathname.startsWith("/api/")) {
    await handleApi(req, res, url);
    return;
  }

  // Serve Vite built static assets from dist/
  if (existsSync(DIST)) {
    const safeRel = path.normalize(url.pathname).replace(/^(\.\.(\/|\\|$))+/, "");
    const candidate = path.join(DIST, safeRel);
    if (
      candidate.startsWith(DIST + path.sep) &&
      existsSync(candidate) &&
      statSync(candidate).isFile()
    ) {
      serveStatic(res, candidate, url.pathname.startsWith("/assets/"));
      return;
    }
  }

  if (url.pathname === "/") {
    res.statusCode = 302;
    res.setHeader("Location", "/dashboard");
    res.end();
    return;
  }

  if (!ROUTE_RE.test(url.pathname)) {
    res.statusCode = 404;
    securityHeaders(res);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not found");
    return;
  }

  // Auth gate on protected HTML routes
  if (url.pathname !== "/login") {
    const cookies = parseCookies(req.headers.cookie);
    const key = cookies.campus || "";
    const valid =
      key &&
      (await db.session.count({
        where: {
          token: digest(key),
          expires: { gt: new Date() },
          user: { active: true, institution: { demo } },
        },
      }));
    if (!valid) {
      res.statusCode = 302;
      res.setHeader("Location", "/login");
      res.end();
      return;
    }
  }

  const indexFile = path.join(DIST, "index.html");
  if (!existsSync(indexFile)) {
    res.statusCode = 503;
    res.end("Frontend build missing. Run npm run build.");
    return;
  }
  serveStatic(res, indexFile, false);
});

server.listen(PORT, HOST, () => {
  console.log(`Campusline server listening on http://${HOST}:${PORT}`);
});
