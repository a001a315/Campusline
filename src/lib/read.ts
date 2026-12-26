import { Prisma } from "@prisma/client";
import { z } from "zod";
import { Actor, db, permit, person } from "./db";
import { check, dates, day, midnight, rate } from "./core";
export type Query = Record<string, string>;
const page = (q: Query) => ({
  take: 20,
  skip:
    20 *
    (z.coerce
      .number()
      .int()
      .min(1)
      .max(100000)
      .parse(q.page || 1) -
      1),
});
const match = (s: string) => ({ contains: s, mode: "insensitive" as const });
const contact = (s: string) => ({
  OR: [{ name: match(s) }, { phone: match(s.replace(/[ ()-]/g, "") || s) }],
});
const employee = { select: person },
  callRefs = { contact: true, employee, department: true };
const recent = { createdAt: "desc" as const };
export function callWhere(a: Actor, q: Query): Prisma.CallWhereInput {
  const s = q.q;
  return {
    ...a.scope,
    ...(q.employee && a.can("calls.read_all") && { employeeId: q.employee }),
    departmentId: q.department || undefined,
    status: q.status || undefined,
    direction: q.direction || undefined,
    recordingStatus: q.recording || undefined,
    transcriptionStatus: q.transcript || undefined,
    leadId:
      q.link === "Linked"
        ? { not: null }
        : q.link === "Unlinked"
          ? null
          : undefined,
    startedAt: q.range && q.range !== "All time" ? dates(q) : undefined,
    ...(s && {
      OR: [
        { contact: contact(s) },
        { externalId: match(s) },
        { employee: { name: match(s) } },
        ...(a.can("transcripts.read")
          ? [{ transcripts: { some: { text: match(s) } } }]
          : []),
      ],
    }),
  };
}
export async function calls(a: Actor, q: Query) {
  permit(a, "calls.read");
  const where = callWhere(a, q),
    order = q.order === "asc" ? "asc" : "desc";
  const [items, total] = await Promise.all([
    db.call.findMany({
      where,
      include: callRefs,
      orderBy: [
        q.sort === "duration" ? { duration: order } : { startedAt: order },
        { id: "asc" },
      ],
      ...page(q),
    }),
    db.call.count({ where }),
  ]);
  return { items, total };
}
export async function detail(a: Actor, id: string) {
  permit(a, "calls.read");
  const c = await db.call.findFirstOrThrow({
    where: { ...a.scope, id },
    include: {
      ...callRefs,
      recording: {
        select: { mime: true, size: true, duration: true, status: true },
      },
    },
  });
  const read = a.can("transcripts.read"),
    where = { ...a.scope, contactId: c.contactId };
  const [transcripts, insights, leads, previous, tasks, events] =
    await Promise.all([
      read
        ? db.transcript.findMany({
            where: { callId: id },
            orderBy: { version: "desc" },
            include: { transcriptSegments: { orderBy: { start: "asc" } } },
          })
        : [],
      read
        ? db.callInsight.findMany({ where: { callId: id }, orderBy: recent })
        : [],
      db.lead.findMany({ where: { ...where, mergedInto: null } }),
      db.call.findMany({
        where: { ...where, id: { not: id } },
        orderBy: { startedAt: "desc" },
        take: 20,
      }),
      db.followUp.findMany({
        where: { ...a.scope, callId: id },
        orderBy: { due: "desc" },
      }),
      db.activityLog.findMany({
        where: { resource: id, institutionId: a.institutionId },
        orderBy: recent,
        include: { user: employee },
      }),
    ]);
  return { ...c, transcripts, insights, leads, previous, tasks, events };
}
export function leadWhere(a: Actor, q: Query) {
  return {
    ...a.scope,
    mergedInto: null,
    ...(q.employee && a.can("calls.read_all") && { employeeId: q.employee }),
    status: q.status || undefined,
    course: q.course || undefined,
    source: q.source || undefined,
    contact: q.q ? contact(q.q) : undefined,
  };
}
export async function leads(a: Actor, q: Query) {
  permit(a, "leads.read");
  const where = leadWhere(a, q);
  return {
    items: await db.lead.findMany({
      where,
      include: {
        employee,
        contact: true,
        calls: { where: a.scope, take: 1, orderBy: { startedAt: "desc" } },
        followUps: {
          where: { ...a.scope, status: "Pending" },
          orderBy: { due: "asc" },
          take: 1,
        },
      },
      orderBy: recent,
      ...page(q),
    }),
    total: await db.lead.count({ where }),
  };
}
export async function lead(a: Actor, id: string) {
  permit(a, "leads.read");
  const l = await db.lead.findFirstOrThrow({
    where: { ...a.scope, id, mergedInto: null },
    include: {
      contact: true,
      employee,
      leadNotes: { include: { user: employee }, orderBy: recent },
      followUps: { where: a.scope, orderBy: { due: "asc" } },
    },
  });
  return {
    ...l,
    calls: await db.call.findMany({
      where: { ...a.scope, OR: [{ contactId: l.contactId }, { leadId: id }] },
      include: callRefs,
      orderBy: { startedAt: "desc" },
    }),
    events: await db.activityLog.findMany({
      where: { resource: id, institutionId: a.institutionId },
      orderBy: recent,
    }),
  };
}
export async function followups(a: Actor, q: Query) {
  permit(a, "followups.manage");
  const calendar = q.display === "Calendar";
  const month = z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .parse(
      q.view === "Today" ? day().slice(0, 7) : q.month || day().slice(0, 7),
    );
  const first = midnight(month + "-01"),
    last = midnight(day(new Date(+first + 32 * 86400000)).slice(0, 7) + "-01");
  const now = new Date(),
    due =
      q.view === "Today"
        ? dates({ range: "Today" })
        : q.view === "Upcoming"
          ? { gte: now }
          : q.view === "Overdue"
            ? { lt: now }
            : undefined;
  const where = {
    ...a.scope,
    ...(q.employee && a.can("calls.read_all") && { employeeId: q.employee }),
    priority: q.priority || undefined,
    ...(calendar && { AND: [{ due: { gte: first, lt: last } }] }),
    status: due ? "Pending" : q.view && q.view !== "All" ? q.view : undefined,
    due,
    ...(q.q && { OR: [{ contact: contact(q.q) }, { title: match(q.q) }] }),
  };
  return {
    items: await db.followUp.findMany({
      where,
      include: { employee, contact: true },
      orderBy: { due: "asc" },
      ...page(q),
    }),
    total: await db.followUp.count({ where }),
  };
}
export async function home(a: Actor, q: Query) {
  permit(a, "calls.read");
  const period = dates(q),
    start = period.gte,
    end = period.lt,
    span = +end - +start;
  const scope = {
    ...a.scope,
    ...(q.employee && a.can("calls.read_all") && { employeeId: q.employee }),
  };
  const where = { ...scope, startedAt: period },
    pending = { ...scope, status: "Pending" };
  const counts = async (startedAt: typeof period) => {
    const w = { ...scope, startedAt };
    const [status, directions, avg, recordings, queue] = await Promise.all([
      db.call.groupBy({ by: ["status"], where: w, _count: true }),
      db.call.groupBy({ by: ["direction"], where: w, _count: true }),
      db.call.aggregate({
        where: { ...w, status: "Answered" },
        _avg: { duration: true },
      }),
      db.call.count({ where: { ...w, recordingStatus: "Available" } }),
      db.call.count({
        where: {
          ...w,
          recordingStatus: "Available",
          transcriptionStatus: {
            in: ["PENDING", "PROCESSING", "QUEUED", "RETRYING"],
          },
        },
      }),
    ]);
    const s = (key: string) =>
        status.find((x) => x.status === key)?._count || 0,
      d = (key: string) =>
        directions.find((x) => x.direction === key)?._count || 0;
    return {
      total: status.reduce((v, x) => v + x._count, 0),
      answered: s("Answered"),
      missed: s("Missed"),
      busy: s("Busy"),
      failed: s("Failed"),
      incoming: d("Incoming"),
      outgoing: d("Outgoing"),
      average: Math.round(avg._avg.duration || 0),
      recordings,
      queue,
    };
  };
  const bucket = span === 86400000 ? "hour" : "day";
  const trends = async (group: string) =>
    db.$queryRaw<
      {
        bucket: Date;
        average: number;
        incoming: number;
        outgoing: number;
        answered: number;
        missed: number;
      }[]
    >(
      Prisma.sql`SELECT date_trunc(${group},"startedAt"+interval '330 minutes') as bucket, COALESCE(avg(duration) filter(where status='Answered'),0)::int average, count(*) filter(where direction='Incoming')::int incoming,count(*) filter(where direction='Outgoing')::int outgoing,count(*) filter(where status='Answered')::int answered,count(*) filter(where status='Missed')::int missed FROM "Call" WHERE "institutionId"=${a.institutionId}::uuid AND "startedAt">=${start.toISOString().slice(0, -1)}::timestamp AND "startedAt"<${end.toISOString().slice(0, -1)}::timestamp ${scope.employeeId ? Prisma.sql`AND "employeeId"=${scope.employeeId}::uuid` : Prisma.empty} GROUP BY 1 ORDER BY 1`,
    );
  const pipeline = { ...scope, mergedInto: null, createdAt: period };
  const [
    stats,
    prior,
    rows,
    recentCalls,
    callbacks,
    missed,
    people,
    departments,
    stages,
    courses,
    counsellors,
    open,
    summaries,
    config,
    completed,
    scheduled,
  ] = await Promise.all([
    counts(period),
    counts({ gte: new Date(+start - span), lt: start }),
    trends(bucket),
    db.call.findMany({
      where,
      orderBy: { startedAt: "desc" },
      take: 6,
      include: callRefs,
    }),
    db.followUp.findMany({
      where: { ...pending, due: { gte: new Date() } },
      include: { contact: true, employee },
      orderBy: { due: "asc" },
      take: 5,
    }),
    db.call.findMany({
      where: {
        ...where,
        status: "Missed",
        disposition: "Open",
        followUps: { none: { status: { in: ["Completed", "Pending"] } } },
      },
      include: callRefs,
      orderBy: { startedAt: "desc" },
      take: 5,
    }),
    db.call.groupBy({ by: ["employeeId", "status"], where, _count: true }),
    db.call.groupBy({ by: ["departmentId"], where, _count: true }),
    db.lead.groupBy({ by: ["status"], where: pipeline, _count: true }),
    db.lead.groupBy({ by: ["course"], where: pipeline, _count: true }),
    db.lead.groupBy({ by: ["employeeId"], where: pipeline, _count: true }),
    db.followUp.count({ where: pending }),
    a.can("transcripts.read")
      ? db.callInsight.findMany({
          where: { call: where },
          include: { call: { select: { contact: true } } },
          orderBy: recent,
          take: 4,
        })
      : [],
    a.can("integrations.manage")
      ? db.integrationConfiguration.findFirst({
          where: { institutionId: a.institutionId },
        })
      : null,
    db.followUp.count({
      where: { ...scope, due: period, status: "Completed" },
    }),
    db.followUp.count({
      where: { ...scope, due: period, status: { not: "Cancelled" } },
    }),
  ]);
  const step = bucket === "hour" ? 3600000 : 86400000;
  const series = Array.from({ length: span / step }, (_, i) => {
    const stamp = +start + 19800000 + step * i;
    const r = rows.find((x) => +x.bucket === stamp);
    return {
      label: new Date(stamp).toLocaleString(
        "en-IN",
        bucket === "day"
          ? { day: "numeric", month: "short", timeZone: "UTC" }
          : { hour: "numeric", timeZone: "UTC" },
      ),
      average: r?.average || 0,
      incoming: r?.incoming || 0,
      outgoing: r?.outgoing || 0,
      answered: r?.answered || 0,
      missed: r?.missed || 0,
    };
  });
  const employees = Array.from(new Set(people.map((x) => x.employeeId)))
    .map((id) => {
      const group = people.filter((x) => x.employeeId === id);
      return {
        id,
        total: group.reduce((n, x) => n + x._count, 0),
        answered: group.find((x) => x.status === "Answered")?._count || 0,
        missed: group.find((x) => x.status === "Missed")?._count || 0,
      };
    })
    .sort((a, b) => b.total - a.total);
  const enquiries = stages.reduce((v, x) => v + x._count, 0);
  return {
    stats,
    prior,
    series,
    recentCalls,
    callbacks,
    missed,
    employees,
    departments,
    stages,
    courses,
    counsellors,
    open,
    summaries,
    config,
    enquiries,
    conversion: rate(
      stages.find((s) => s.status === "ADMISSION_COMPLETED")?._count || 0,
      enquiries,
    ),
    completion: rate(completed, scheduled),
    start,
    end,
  };
}
export async function reports(a: Actor, q: Query) {
  permit(a, "analytics.read");
  const createdAt = dates(q),
    call = { ...a.scope, ...(q.employee && { employeeId: q.employee }) };
  const [summary, status, downloads, processing, hours] = await Promise.all([
    home(a, q),
    db.transcript.groupBy({
      by: ["status"],
      where: { call, createdAt },
      _count: true,
    }),
    db.auditLog.count({
      where: {
        institutionId: a.institutionId,
        action: "Recording downloaded",
        createdAt,
      },
    }),
    db.$queryRaw<
      { seconds: number; average: number }[]
    >`SELECT sum(c.duration)::int seconds,avg(EXTRACT(epoch FROM (t."processedAt"-t."createdAt")))::float average FROM "Transcript" t JOIN "Call" c ON c.id=t."callId" WHERE c."institutionId"=${a.institutionId}::uuid AND (${q.employee || null}::uuid IS NULL OR c."employeeId"=${q.employee || null}::uuid) AND t.status='COMPLETED' AND t."createdAt">=${createdAt.gte.toISOString().slice(0, -1)}::timestamp AND t."createdAt"<${createdAt.lt.toISOString().slice(0, -1)}::timestamp`,
    db.$queryRaw<
      { hour: number; total: number }[]
    >`SELECT extract(hour FROM "startedAt"+interval '330 minutes')::int AS "hour",count(*)::int total FROM "Call" WHERE "institutionId"=${a.institutionId}::uuid AND (${q.employee || null}::uuid IS NULL OR "employeeId"=${q.employee || null}::uuid) AND "startedAt">=${createdAt.gte.toISOString().slice(0, -1)}::timestamp AND "startedAt"<${createdAt.lt.toISOString().slice(0, -1)}::timestamp GROUP BY 1 ORDER BY 1`,
  ]);
  return { ...summary, status, downloads, processing: processing[0], hours };
}
export async function me(a: Actor) {
  const { institutionId } = a;
  return {
    ...a,
    users: await db.user.findMany({
      where: {
        institutionId,
        active: true,
        ...(!a.can("calls.read_all") && { id: a.id }),
      },
      select: person,
      orderBy: { name: "asc" },
    }),
    departments: await db.department.findMany({ where: { institutionId } }),
    pending: await db.followUp.count({
      where: {
        ...a.scope,
        status: "Pending",
        due: { lt: new Date(+midnight(day()) + 86400000) },
      },
    }),
  };
}
export async function team(a: Actor) {
  permit(a, "users.manage");
  return db.user.findMany({
    where: { institutionId: a.institutionId },
    select: {
      ...person,
      email: true,
      extension: true,
      active: true,
      userRole: { include: { role: true } },
      _count: { select: { calls: true, leads: true, followUps: true } },
    },
    orderBy: { name: "asc" },
  });
}
export async function integrations(a: Actor) {
  permit(a, "integrations.manage");
  const where = { institutionId: a.institutionId };
  return {
    config: await db.integrationConfiguration.findFirst({ where }),
    jobs: await db.backgroundJob.findMany({
      where,
      orderBy: recent,
      take: 50,
      omit: { payload: true },
    }),
    jobsByStatus: await db.backgroundJob.groupBy({
      by: ["kind", "status"],
      where,
      _count: true,
    }),
    sarvam: !!process.env.SARVAM_API_KEY,
    transcripts: await db.transcript.groupBy({
      by: ["status"],
      where,
      _count: true,
    }),
  };
}
export async function notifications(a: Actor) {
  const where = { userId: a.id, institutionId: a.institutionId };
  return {
    items: await db.notification.findMany({ where, orderBy: recent, take: 40 }),
    unread: await db.notification.count({ where: { ...where, read: false } }),
    exports: await db.backgroundJob.findMany({
      where: {
        ...where,
        kind: "Export",
        createdAt: { gt: new Date(Date.now() - 86400000) },
      },
      include: { exportJob: true },
      orderBy: recent,
      take: 15,
    }),
  };
}
export async function search(a: Actor, s: string) {
  check(s && s.trim().length >= 2, "Enter two characters", 422);
  const q = { q: s };
  const [c, l, f, u] = await Promise.all([
    calls(a, q),
    leads(a, q),
    followups(a, q),
    a.can("users.manage")
      ? db.user.findMany({
          where: { institutionId: a.institutionId, name: match(s) },
          select: person,
          take: 5,
        })
      : [],
  ]);
  return {
    Calls: c.items.slice(0, 6).map((x) => ({
      name: x.contact.name + " · " + x.externalId,
      href: "/calls/" + x.id,
    })),
    Leads: l.items.slice(0, 5).map((x) => ({
      name: x.contact.name + " · " + x.course,
      href: "/leads/" + x.id,
    })),
    Callbacks: f.items.slice(0, 5).map((x) => ({
      name: x.contact.name + " · " + x.title,
      href: "/follow-ups?q=" + encodeURIComponent(x.contact.name),
    })),
    Team: u.map((x) => ({ name: x.name, href: "/team" })),
  };
}
