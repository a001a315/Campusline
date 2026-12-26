import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, demo, config, actor } from "../src/lib/db";
import { sync } from "../src/lib/integrations/telephony";
import { detail } from "../src/lib/read";
import { setTimeout as sleep } from "node:timers/promises";
test("demo API integration suite", { skip: !demo }, async (t) => {
  const base = config().APP_URL;
  async function login(user: string) {
    let cookie = "";
    async function request(
      path: string,
      data?: unknown,
      headers: Record<string, string> = {},
    ) {
      const res = await fetch(base + "/api/" + path, {
        method: data ? "POST" : "GET",
        body: data ? JSON.stringify(data) : undefined,
        headers: {
          cookie,
          "Content-Type": "application/json",
          origin: base,
          ...headers,
        },
      });
      if (path === "login")
        cookie = res.headers.get("set-cookie")!.split(";")[0];
      return res;
    }
    assert.equal(
      (
        await request("login", {
          email: user + "@demo.test",
          password: "Campus-demo-2026",
        })
      ).status,
      200,
    );
    return request;
  }
  const admin = await login("admin"),
    staff = await login("staff");
  const a = await actor(
    (await db.user.findUniqueOrThrow({ where: { email: "admin@demo.test" } }))
      .id,
  );
  const c = await db.call.findFirstOrThrow({
    where: {
      institutionId: a.institutionId,
      recordingStatus: "Available",
      employeeId: a.id,
    },
  });
  await t.test(
    "denies forgery, unsigned webhooks and unauthorized staff",
    async () => {
      assert.equal(
        (await admin("calls/sync", {}, { origin: "https://invalid.test" }))
          .status,
        403,
      );
      assert.equal((await admin("webhooks/myoperator", {})).status, 401);
      assert.equal((await staff("team")).status, 403);
      assert.equal(
        (await staff("calls/" + c.id + "/recording/download")).status,
        403,
      );
      assert.equal((await staff("calls/" + c.id)).status, 404);
      assert.equal(
        (
          await admin("calls/" + c.id + "/recording/stream", undefined, {
            range: "bytes=0-3",
          })
        ).status,
        206,
      );
    },
  );
  await t.test(
    "chart bins match call and analytics totals in IST",
    async () => {
      for (const range of ["Today", "Last 7 days", "Last 30 days"]) {
        const r = await admin(
          "analytics/calls?range=" + encodeURIComponent(range),
        );
        assert.equal(r.status, 200);
        const d = (await r.json()).data;
        assert.equal(
          d.series.reduce(
            (v: number, row: { incoming: number; outgoing: number }) =>
              v + row.incoming + row.outgoing,
            0,
          ),
          d.stats.total,
        );
        assert.equal(
          d.hours.reduce(
            (v: number, row: { total: number }) => v + row.total,
            0,
          ),
          d.stats.total,
        );
      }
    },
  );
  await t.test("institution isolation", async () => {
    const institutionId = randomUUID();
    await assert.rejects(
      detail({ ...a, institutionId, scope: { institutionId } }, c.id),
    );
  });
  await t.test("repeated sync is idempotent", async () => {
    await sync(a, new Date(0));
    const n = await db.call.count();
    await sync(a, new Date(0));
    assert.equal(await db.call.count(), n);
  });
  await t.test("duplicate requests and transcript lifecycle", async () => {
    const url =
      "calls/" +
      c.id +
      "/transcript" +
      (c.transcriptionStatus === "COMPLETED" ? "/regenerate" : "");
    const results = await Promise.all([admin(url, {}), admin(url, {})]);
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
    for (let n = 0; n < 30; n++) {
      await sleep(500);
      const current = await db.call.findUniqueOrThrow({ where: { id: c.id } });
      if (current.transcriptionStatus === "COMPLETED") return;
    }
    assert.fail("Worker timeout");
  });
  await t.test("manual retention remains disabled by default", async () => {
    const response = await admin("retention");
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.recordings, 0);
    assert.equal(data.transcripts, 0);
    assert.equal((await admin("retention", { confirm: "DELETE" })).status, 409);
  });
  await t.test("create and link a lead from a call", async () => {
    const original = await db.call.findFirstOrThrow({
      where: {
        institutionId: a.institutionId,
        leadId: null,
        contact: { leads: { none: {} } },
      },
      include: { contact: true },
    });
    const response = await admin("leads", {
      callId: original.id,
      phone: original.contact.phone,
      name: original.contact.name,
      source: "Call",
      course: "BBA",
      status: "INTERESTED",
      intent: "UNKNOWN",
    });
    assert.equal(response.status, 200);
    const id = (await response.json()).data.id;
    assert.equal(
      (await db.call.findUniqueOrThrow({ where: { id: original.id } })).leadId,
      id,
    );
    await db.call.update({
      where: { id: original.id },
      data: { leadId: null },
    });
    await db.lead.delete({ where: { id } });
    await db.notification.deleteMany({ where: { href: "/leads/" + id } });
  });
  await t.test("separate insights job leaves staff notes intact", async () => {
    const res = await admin("calls/" + c.id + "/insights", {});
    assert.equal(res.status, 200);
    const job = (await res.json()).data.id;
    for (let n = 0; n < 25; n++) {
      await sleep(500);
      if (
        (await db.backgroundJob.findUniqueOrThrow({ where: { id: job } }))
          .status === "COMPLETED"
      )
        break;
    }
    const record = await detail(a, c.id);
    assert.equal(record.notes, c.notes);
    assert(
      record.insights.some((x) => x.transcriptId === record.transcripts[0].id),
    );
  });
  await t.test("async CSV, Excel and ZIP are private", async () => {
    for (const format of ["csv", "xlsx", "zip"]) {
      const r = await admin("exports", {
        format,
        ids: [c.id],
        source: "calls",
      });
      assert.equal(r.status, 200);
      const id = (await r.json()).data.id;
      for (let n = 0; n < 30; n++) {
        await sleep(500);
        const j = (await (await admin("exports/" + id)).json()).data;
        if (j.status === "COMPLETED") break;
      }
      const path = "exports/" + id + "/download";
      assert.equal((await staff(path)).status, 403);
      const bytes = Buffer.from(await (await admin(path)).arrayBuffer());
      assert.equal(
        bytes.subarray(0, 2).toString(),
        format === "csv" ? "Ca" : "PK",
      );
    }
  });
  await admin("logout", {});
  await staff("logout", {});
}).finally(() => db.$disconnect());
