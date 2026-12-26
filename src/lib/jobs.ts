import { Prisma, BackgroundJob } from "@prisma/client";
import { Actor, db, audit, permit, demo, digest, actor } from "./db";
import {
  check,
  isBusy,
  Problem,
  later,
  midnight,
  day,
  languages,
} from "./core";
import { model, transcribe } from "./integrations/sarvam";
import { audio, sync, provider } from "./integrations/telephony";
import { insight, mockInsight } from "./integrations/insights";
import { z } from "zod";
export const exportSchema = z.object({
  source: z.enum(["calls", "leads", "analytics"]),
  format: z.enum(["csv", "xlsx", "zip"]),
  filters: z.record(z.string(), z.string().max(300)).default({}),
  ids: z.array(z.uuid()).max(100).default([]),
});
export async function enqueue(
  a: Actor,
  kind: string,
  resource: string,
  payload: Prisma.InputJsonObject = {},
  tx: Prisma.TransactionClient = db,
) {
  const institutionId = a.institutionId,
    userId = a.id;
  const dedupe = [
    institutionId,
    kind,
    resource,
    kind === "Export" ? userId + digest(JSON.stringify(payload)) : "",
  ].join("/");
  const job = await tx.backgroundJob.create({
    data: { institutionId, userId, kind, resource, dedupe, payload },
  });
  await tx.activityLog.create({
    data: { institutionId, userId, resource, action: kind + " queued" },
  });
  await audit(a, kind + " requested", resource, "Queued", tx);
  return { id: job.id, status: job.status };
}
export async function requestTranscript(
  a: Actor,
  resource: string,
  mode: string,
  language: string,
) {
  permit(a, "transcripts.generate");
  check(demo || process.env.SARVAM_API_KEY, "Sarvam is not configured", 409);
  const institutionId = a.institutionId;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Institution" WHERE id=${institutionId}::uuid FOR UPDATE`;
    const call = await tx.call.findFirstOrThrow({
      where: { ...a.scope, id: resource },
      include: { transcripts: { orderBy: { version: "desc" }, take: 1 } },
    });
    check(
      call.recordingStatus === "Available" && call.status === "Answered",
      "Recording required",
      409,
    );
    check(!isBusy(call.transcriptionStatus), "Already queued", 409);
    const prev = call.transcripts[0];
    if (prev)
      check(
        (mode === "regenerate" && a.settings.regenerate) ||
          (mode === "retry" &&
            ["FAILED", "CANCELLED", "UNSUPPORTED"].includes(prev.status)),
        "Use explicit regeneration or retry",
        409,
      );
    for (const [limit, gte] of [
      [a.settings.daily, midnight(day())],
      [a.settings.monthly, midnight(day().slice(0, 8) + "01")],
    ] as const) {
      check(
        (await tx.transcript.count({
          where: { institutionId, createdAt: { gte } },
        })) < limit,
        "Processing cap reached",
        409,
      );
    }
    const t = await tx.transcript.create({
      data: {
        institutionId,
        callId: resource,
        model: demo ? "Fixture v1" : model,
        language: z.enum(languages).parse(language || a.settings.language),
        status: "QUEUED",
        version: (prev?.version || 0) + 1,
        provider: demo ? "Demo" : "Sarvam",
      },
    });
    await tx.call.update({
      where: { id: resource },
      data: { transcriptionStatus: "QUEUED" },
    });
    return enqueue(a, "Transcript", resource, { transcript: t.id, mode }, tx);
  });
}
export async function requestInsight(a: Actor, id: string) {
  permit(a, "insights.generate");
  check(demo, "No live analysis provider configured", 409);
  const t = await db.transcript.findFirstOrThrow({
    where: { call: { ...a.scope, id }, status: "COMPLETED" },
    orderBy: { version: "desc" },
  });
  return enqueue(a, "Insights", id, { transcript: t.id });
}
async function state(
  j: BackgroundJob,
  status: string,
  error?: string,
  data: Prisma.TranscriptUpdateInput = {},
) {
  const { institutionId, resource, userId } = j;
  const id = z.object({ transcript: z.uuid() }).parse(j.payload).transcript;
  await db.$transaction([
    db.transcript.update({
      where: { id, institutionId, callId: resource },
      data: { status, error: error ?? null, ...data },
    }),
    db.call.update({
      where: { id: resource, institutionId },
      data: { transcriptionStatus: status },
    }),
    db.activityLog.create({
      data: {
        institutionId,
        userId,
        resource,
        action: "Transcript " + status.toLowerCase(),
      },
    }),
  ]);
}
export async function run(j: BackgroundJob) {
  const { institutionId, userId, resource, kind, id } = j;
  const link =
    kind === "Retention" || kind === "Sync"
      ? "/integrations"
      : kind === "Export"
        ? "/exports"
        : "/calls/" + resource;
  let status = "COMPLETED",
    error: string | undefined;
  const heartbeat = setInterval(
    () =>
      void db.backgroundJob
        .updateMany({
          where: { id, status: "PROCESSING" },
          data: { lockedAt: new Date() },
        })
        .catch(() => {}),
    15000,
  );
  try {
    const a = await actor(userId);
    check(institutionId === a.institutionId);
    if (kind === "Retention") {
      const policy = z
        .object({ audioDays: z.number(), transcriptDays: z.number() })
        .parse(j.payload);
      check(
        policy.audioDays === a.settings.audioDays &&
          policy.transcriptDays === a.settings.transcriptDays,
        "Policy changed. Review again.",
        409,
      );
      await (await import("./retention")).purge(a);
    } else if (kind === "Export") {
      permit(a, "reports.export");
      await (await import("./exports")).generate(a, j);
    } else if (kind === "Sync") {
      permit(a, "integrations.manage");
      const since = new Date(Date.now() - a.settings.historyDays * 86400000);
      const count = await sync(a, since);
      await db.syncJob.upsert({
        where: { jobId: id },
        create: { jobId: id, count, since },
        update: { count },
      });
    } else {
      const call = await db.call.findFirstOrThrow({
        where: { ...a.scope, id: resource },
        include: { recording: true },
      });
      if (kind === "Recording") {
        permit(a, "recordings.play");
        check(
          call.recording && demo,
          "Retrieval requires a configured provider",
          409,
        );
        await provider.audio(resource);
        await db.call.update({
          where: { id: resource },
          data: {
            recordingStatus: "Available",
            recording: {
              update: { status: "Available", retrievedAt: new Date() },
            },
          },
        });
      } else {
        const transcriptId = z
          .object({ transcript: z.uuid() })
          .parse(j.payload).transcript;
        const t = await db.transcript.findFirstOrThrow({
          where: { id: transcriptId, institutionId, callId: resource },
        });
        if (kind === "Transcript") {
          permit(a, "transcripts.generate");
          check(call.recording, "Recording unavailable", 404);
          if (t.status !== "COMPLETED") {
            await state(j, "PROCESSING");
            const result = await transcribe(
              await audio(call.recording),
              t.language,
              demo,
            );
            await state(j, "COMPLETED", undefined, {
              ...result,
              processedAt: new Date(),
            });
            if (a.settings.autoInsight && demo)
              await requestInsight(a, resource).catch(() => {});
          }
        } else {
          permit(a, "insights.generate");
          check(demo && kind === "Insights");
          const details = insight.parse(await mockInsight.generate(t.text));
          await db.callInsight.create({
            data: {
              institutionId,
              transcriptId,
              callId: resource,
              summary: details.shortSummary,
              details,
              model: mockInsight.model,
              promptVersion: "1",
            },
          });
        }
      }
    }
  } catch (e) {
    const code =
      e instanceof Problem ? e.code : e instanceof z.ZodError ? 422 : 503;
    error = e instanceof Problem ? e.message : "Job could not complete";
    status =
      (code === 429 || code === 408 || code >= 500) && j.attempts < 4
        ? "RETRYING"
        : code === 415
          ? "UNSUPPORTED"
          : "FAILED";
    if (kind === "Transcript") await state(j, status, error);
  } finally {
    clearInterval(heartbeat);
  }
  const retry = status === "RETRYING";
  if (kind === "Sync") {
    const key = { institutionId, provider: provider.name },
      info =
        status === "COMPLETED"
          ? { lastSuccess: new Date() }
          : { lastFailure: new Date() };
    await db.integrationConfiguration.upsert({
      where: { institutionId_provider: key },
      create: { ...key, ...info },
      update: info,
    });
  }
  await db.backgroundJob.update({
    where: { id },
    data: {
      status,
      error,
      progress: status === "COMPLETED" ? 100 : j.progress,
      dedupe: retry ? j.dedupe : null,
      finishedAt: retry ? null : new Date(),
      runAt: later(j.attempts),
    },
  });
  if (!retry)
    await db.notification.create({
      data: {
        institutionId,
        userId,
        title: kind + " " + status.toLowerCase(),
        href: link,
      },
    });
  console.log(JSON.stringify({ job: id, kind, status, attempt: j.attempts }));
}
export async function claim() {
  const [j] = await db.$queryRaw<
    BackgroundJob[]
  >`UPDATE "BackgroundJob" SET status='PROCESSING',"lockedAt"=now(),"updatedAt"=now(),attempts=attempts+1 WHERE id=(SELECT b.id FROM "BackgroundJob" b JOIN "Institution" i ON i.id=b."institutionId" WHERE i.demo=${demo} AND ((b.status IN ('QUEUED','RETRYING') AND b."runAt"<=now()) OR (b.status='PROCESSING' AND b."lockedAt"<now()-interval '5 minutes')) ORDER BY b."runAt" LIMIT 1 FOR UPDATE OF b SKIP LOCKED) RETURNING *`;
  return j;
}
export async function cancel(a: Actor, id: string) {
  const j = await db.backgroundJob.findFirstOrThrow({
    where: {
      id,
      userId: a.id,
      institutionId: a.institutionId,
      status: { in: ["QUEUED", "RETRYING"] },
    },
  });
  await db.backgroundJob.update({
    where: { id, status: j.status },
    data: { status: "CANCELLED", dedupe: null, finishedAt: new Date() },
  });
  if (j.kind === "Transcript") await state(j, "CANCELLED");
  await audit(a, "Cancelled", id);
}
export async function maintain() {
  await db.session.deleteMany({ where: { expires: { lt: new Date() } } });
  await db.throttle.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 120000) } },
  });
  await (await import("./exports")).cleanup();
  const admins = await db.user.findMany({
    where: {
      active: true,
      institution: { demo },
      userRole: {
        role: { name: { in: ["SUPER_ADMIN", "INSTITUTION_ADMIN"] } },
      },
    },
    distinct: ["institutionId"],
    select: { id: true },
  });
  for (const u of admins) {
    const a = await actor(u.id),
      { settings: s, institutionId } = a;
    const tasks = await db.followUp.findMany({
      where: {
        institutionId,
        status: "Pending",
        due: { lt: new Date(Date.now() + s.reminder * 60000) },
        employee: { notify: true },
      },
      select: { id: true, employeeId: true, due: true },
    });
    if (tasks.length)
      await db.notification.createMany({
        data: tasks.map((t) => ({
          userId: t.employeeId,
          institutionId,
          key:
            t.id +
            t.due.toISOString() +
            (+t.due < Date.now() ? "late" : "soon"),
          title:
            +t.due < Date.now() ? "Overdue follow-up" : "Upcoming callback",
          href: "/follow-ups/" + t.id,
        })),
        skipDuplicates: true,
      });
    if (
      demo &&
      !(await db.backgroundJob.count({
        where: {
          institutionId,
          kind: "Sync",
          createdAt: { gt: new Date(Date.now() - 3600000) },
        },
      }))
    )
      await enqueue(a, "Sync", institutionId).catch(() => {});
    if (s.auto) {
      const rows = await db.call.findMany({
        where: {
          institutionId,
          status: "Answered",
          transcriptionStatus: "PENDING",
          duration: { gte: s.minimum },
          direction: s.direction || undefined,
          employeeId: s.employee || undefined,
          departmentId: s.department || undefined,
          recordingStatus: "Available",
        },
        orderBy: { startedAt: "desc" },
        take: 10,
      });
      for (const c of rows)
        await requestTranscript(a, c.id, "", s.language).catch(() => {});
    }
  }
}
