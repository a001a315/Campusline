import { mkdir, rm } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ZipFile } from "yazl";
import Excel from "exceljs";
import { BackgroundJob } from "@prisma/client";
import { Actor, db, permit, audit } from "./db";
import { check } from "./core";
import { exportSchema } from "./jobs";
import { callWhere, leadWhere, reports } from "./read";
import { audio } from "./integrations/telephony";
import { z } from "zod";
export const pathFor = (id: string) => ".private/" + z.uuid().parse(id);
export const safe = (v: unknown) =>
  String(v ?? "").replace(/^(?=\s*[=+@-])/, "'");
export async function generate(a: Actor, j: BackgroundJob) {
  const { filters, ids, source, format } = exportSchema.parse(j.payload);
  const file = pathFor(j.id);
  await mkdir(".private", { recursive: true, mode: 0o700 });
  await db.exportJob.upsert({
    where: { jobId: j.id },
    create: { jobId: j.id, format, expires: new Date(Date.now() + 86400000) },
    update: {},
  });
  try {
    if (format === "zip") {
      permit(a, "recordings.bulk_download");
      const rows = await db.recording.findMany({
        where: { call: { ...a.scope, id: { in: ids } }, status: "Available" },
      });
      check(
        rows.length && rows.length === ids.length,
        "Select available recordings only",
        422,
      );
      const zip = new ZipFile(),
        done = pipeline(zip.outputStream, createWriteStream(file));
      let i = 0;
      for (const r of rows) {
        const bytes = await audio(r);
        await new Promise<void>((resolve, reject) => {
          const stream = Readable.from([bytes]);
          stream.on("end", resolve).on("error", reject);
          zip.addReadStream(stream, r.callId + ".wav");
        });
        await db.backgroundJob.update({
          where: { id: j.id },
          data: { progress: Math.floor((++i * 98) / rows.length) },
        });
      }
      zip.end();
      await done;
    } else {
      const book = new Excel.Workbook(),
        sheet = book.addWorksheet(source);
      const row = (...cells: unknown[]) => sheet.addRow(cells.map(safe));
      if (source === "analytics") {
        const r = await reports(a, filters);
        row(
          "From UTC",
          r.start.toISOString(),
          "Until UTC (exclusive)",
          r.end.toISOString(),
        );
        Object.entries({
          ...r.stats,
          enquiries: r.enquiries,
          conversion: r.conversion,
          completion: r.completion,
          downloads: r.downloads,
        }).forEach(([k, v]) => row(k, v));
        const users = await db.user.findMany({
          where: { institutionId: a.institutionId },
        });
        row("Employee", "Calls", "Answered", "Missed");
        r.employees.forEach((x) =>
          row(
            users.find((u) => u.id === x.id)?.name,
            x.total,
            x.answered,
            x.missed,
          ),
        );
        row("Period", "Incoming", "Outgoing");
        r.series.forEach((x) => row(x.label, x.incoming, x.outgoing));
      } else if (source === "leads") {
        row("Name", "Phone", "Email", "Course", "Source", "Status", "Employee");
        const list = await db.lead.findMany({
          where: leadWhere(a, filters),
          include: { contact: true, employee: { select: { name: true } } },
          take: 50001,
        });
        check(list.length <= 50000, "Narrow the export to 50,000 rows", 422);
        list.forEach((x) =>
          row(
            x.contact.name,
            x.contact.phone,
            x.contact.email,
            x.course,
            x.source,
            x.status,
            x.employee.name,
          ),
        );
      } else {
        row(
          "Call ID",
          "Name",
          "Phone",
          "Employee",
          "Direction",
          "Status",
          "Start UTC",
          "Seconds",
          "Recording",
          "Transcript",
        );
        const list = await db.call.findMany({
          where: {
            ...callWhere(a, filters),
            ...(ids.length && { id: { in: ids } }),
          },
          include: { contact: true, employee: { select: { name: true } } },
          take: 50001,
        });
        check(list.length <= 50000, "Narrow the export to 50,000 rows", 422);
        list.forEach((x) =>
          row(
            x.externalId,
            x.contact.name,
            x.contact.phone,
            x.employee.name,
            x.direction,
            x.status,
            x.startedAt.toISOString(),
            x.duration,
            x.recordingStatus,
            x.transcriptionStatus,
          ),
        );
      }
      await book[format].writeFile(file);
    }
    await audit(
      a,
      format === "zip" ? "Bulk recordings" : source + " exported",
      j.id,
    );
  } catch (e) {
    await rm(file, { force: true });
    throw e;
  }
}
export async function cleanup() {
  const old = await db.exportJob.findMany({
    where: { expires: { lt: new Date() } },
  });
  for (const x of old) {
    await rm(pathFor(x.jobId), { force: true });
    await db.exportJob.delete({ where: { id: x.id } });
  }
}
