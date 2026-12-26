import { Actor, db, audit, permit } from "./db";
import { check } from "./core";
import { remove } from "./integrations/storage";
export function retentionWhere(a: Actor) {
  const before = (days: number) => new Date(Date.now() - 86400000 * days);
  const { institutionId, settings: s } = a;

  return {
    transcripts: {
      institutionId,
      createdAt: {
        lt: s.transcriptDays ? before(s.transcriptDays) : new Date(0),
      },
      status: { in: ["COMPLETED", "FAILED", "CANCELLED", "UNSUPPORTED"] },
    },
    recordings: {
      institutionId,
      storage: "S3",
      createdAt: { lt: s.audioDays ? before(s.audioDays) : new Date(0) },
      status: "Available",
    },
  };
}
export async function preview(a: Actor) {
  permit(a, "integrations.manage");
  const where = retentionWhere(a);
  return {
    transcripts: await db.transcript.count({ where: where.transcripts }),
    recordings: await db.recording.count({ where: where.recordings }),
    last: await db.backgroundJob.findFirst({
      where: { institutionId: a.institutionId, kind: "Retention" },
      orderBy: { createdAt: "desc" },
    }),
  };
}
export async function purge(a: Actor) {
  permit(a, "integrations.manage");
  const where = retentionWhere(a),
    { institutionId } = a;
  check(
    a.settings.transcriptDays || a.settings.audioDays,
    "Retention disabled",
    409,
  );
  const rows = await db.transcript.findMany({
    where: where.transcripts,
    select: { id: true, callId: true },
    take: 500,
  });
  for (const { id, callId } of rows) {
    await db.$transaction(async (tx) => {
      if (
        await tx.backgroundJob.count({
          where: {
            institutionId,
            resource: callId,
            status: { in: ["QUEUED", "PROCESSING", "RETRYING"] },
          },
        })
      )
        return;
      await tx.callInsight.deleteMany({
        where: { transcriptId: id, institutionId },
      });
      await tx.transcriptSegment.deleteMany({ where: { transcriptId: id } });
      await tx.transcript.delete({ where: { id, institutionId } });
      const latest = await tx.transcript.findFirst({
        where: { institutionId, callId },
        orderBy: { version: "desc" },
      });
      await tx.call.update({
        where: { institutionId, id: callId },
        data: { transcriptionStatus: latest?.status || "CANCELLED" },
      });
      await audit(
        a,
        "Transcript and derived insights deleted",
        id,
        "Success",
        tx,
      );
    });
  }
  for (const r of await db.recording.findMany({
    where: where.recordings,
    take: 100,
  })) {
    await remove(r);
    await db.$transaction(async (tx) => {
      await tx.recording.update({
        where: { id: r.id, institutionId },
        data: { status: "Expired", objectKey: null },
      });
      await tx.call.update({
        where: { id: r.callId, institutionId },
        data: { recordingStatus: "Expired" },
      });
      await audit(a, "Retained recording removed", r.id, "Success", tx);
    });
  }
}
