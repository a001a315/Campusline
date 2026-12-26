import { z } from "zod";
import { Actor, db, permit, hash, audit, notify, demo } from "./db";
import {
  check,
  Problem,
  normalize,
  roles,
  options,
  intents,
  stages,
} from "./core";
import {
  enqueue,
  requestTranscript,
  requestInsight,
  exportSchema,
  cancel,
} from "./jobs";
import { provider } from "./integrations/telephony";
import { insight, mockInsight, sample } from "./integrations/insights";
const name = z.string().trim().min(1).max(120),
  text = z.string().max(8000),
  uuid = z.uuid(),
  optionalId = z.union([uuid, z.literal("")]).optional();
export async function write(
  a: Actor,
  path: string,
  method: string,
  body: unknown,
) {
  const [root, id, op, extra] = path.split("/"),
    { institutionId, scope } = a;
  const b = z.record(z.string(), z.unknown()).parse(body);
  const log = async (resource: string, action: string) => {
    await db.activityLog.create({
      data: { institutionId, userId: a.id, resource, action },
    });
    await audit(a, action, resource);
  };
  async function owner(current = a.id) {
    const employeeId = uuid.parse(b.employeeId || current);
    if (employeeId !== a.id) permit(a, "leads.assign");
    await db.user.findFirstOrThrow({
      where: { id: employeeId, institutionId, active: true },
    });
    return employeeId;
  }
  if (root === "notifications") {
    await db.notification.updateMany({
      where: { institutionId, userId: a.id, ...(id && { id: uuid.parse(id) }) },
      data: { read: true },
    });
    return;
  }
  if (root === "profile") {
    await db.user.update({
      where: { id: a.id },
      data: { notify: z.boolean().parse(b.notify) },
    });
    return;
  }
  if (root === "retention") {
    permit(a, "integrations.manage");
    const { audioDays, transcriptDays } = a.settings;
    check(
      b.confirm === "DELETE" && (audioDays || transcriptDays),
      "Review and confirm retention first",
      409,
    );
    return enqueue(a, "Retention", institutionId, {
      audioDays,
      transcriptDays,
    });
  }
  if (root === "settings") {
    permit(a, "integrations.manage");
    const settings = options.parse(b);
    if (!demo)
      check(
        !settings.autoInsight,
        "Configure a live insights adapter first",
        422,
      );
    await db.institution.update({
      where: { id: institutionId },
      data: { name: name.parse(b.name), settings },
    });
    await audit(a, "Integration configuration changed", institutionId);
    return;
  }
  if (root === "team") {
    permit(a, "users.manage");
    const data = z
      .object({
        name,
        email: z.email().toLowerCase(),
        departmentId: uuid,
        extension: z.string().max(50).optional(),
        active: z.boolean(),
        role: z.enum(roles),
        password: z.string().min(12).max(128).or(z.literal("")).optional(),
      })
      .parse(b);
    const { role, password, ...fields } = data;
    check(
      id !== a.id,
      "Use a second administrator for changes to your account",
      409,
    );
    const prev = id
      ? await db.user.findFirstOrThrow({
          where: { id: uuid.parse(id), institutionId },
          include: { userRole: { include: { role: true } } },
        })
      : null;
    if (role === "SUPER_ADMIN" || prev?.userRole?.role.name === "SUPER_ADMIN")
      check(a.role === "SUPER_ADMIN");
    await db.department.findFirstOrThrow({
      where: { id: fields.departmentId, institutionId },
    });
    check(prev || password, "Set an initial password", 422);
    const roleId = (await db.role.findUniqueOrThrow({ where: { name: role } }))
      .id;
    const pass = password ? await hash(password) : undefined;
    const u = await db.$transaction(async (tx) => {
      if (prev) {
        await tx.session.deleteMany({ where: { userId: id } });
        return tx.user.update({
          where: { id, institutionId },
          data: { ...fields, hash: pass, userRole: { update: { roleId } } },
        });
      }
      return tx.user.create({
        data: {
          ...fields,
          institutionId,
          hash: pass!,
          userRole: { create: { roleId } },
        },
      });
    });
    await audit(a, "Account permissions updated", u.id);
    return { id: u.id };
  }
  if (path === "calls/sync") {
    permit(a, "integrations.manage");
    check(demo, "MyOperator contract required", 409);
    return enqueue(a, "Sync", institutionId);
  }
  if (root === "integrations") {
    permit(a, "integrations.manage");
    if (id === "jobs" && extra === "retry") {
      const j = await db.backgroundJob.findFirstOrThrow({
        where: { id: uuid.parse(op), institutionId, status: "FAILED" },
      });
      if (j.kind === "Transcript")
        return requestTranscript(a, j.resource, "retry", "");
      if (j.kind === "Insights") return requestInsight(a, j.resource);
      check(
        j.kind === "Sync" || j.kind === "Recording",
        "Request a new export",
        409,
      );
      return enqueue(a, j.kind, j.resource);
    }
    if (op === "test") {
      if (id === "myoperator")
        return {
          message: (await provider.test())
            ? "Demo adapter ready"
            : "Unavailable",
        };
      if (id === "sarvam") {
        check(demo || process.env.SARVAM_API_KEY, "Missing API key", 409);
        return {
          message: demo
            ? "Demo transcription enabled"
            : "Key present. No network request made.",
        };
      }
      if (id === "insights" && demo)
        return {
          message: insight.parse(await mockInsight.generate(sample))
            .shortSummary,
        };
    }
  }
  if (root === "jobs" && op === "cancel") return cancel(a, uuid.parse(id));
  if (
    ["exports", "analytics/export", "recordings/bulk-download"].includes(path)
  ) {
    permit(a, "reports.export");
    const data = exportSchema.parse(
      path === "recordings/bulk-download"
        ? { ...b, source: "calls", format: "zip" }
        : path === "analytics/export"
          ? { ...b, source: "analytics" }
          : b,
    );
    if (data.format === "zip") {
      permit(a, "recordings.bulk_download");
      check(data.ids.length, "Select recordings", 422);
    }
    return enqueue(a, "Export", data.source, data);
  }
  if (root === "calls") {
    permit(a, "calls.read");
    const c = await db.call.findFirstOrThrow({
      where: { ...scope, id: uuid.parse(id) },
    });
    if (op === "transcript")
      return requestTranscript(
        a,
        id,
        extra || "",
        z.string().parse(b.language || ""),
      );
    if (op === "recording" && extra === "retry") {
      check(
        c.recordingStatus === "Pending" && demo,
        "Retrieval unavailable",
        409,
      );
      return enqueue(a, "Recording", id);
    }
    if (op === "insights") {
      if (!extra) return requestInsight(a, id);
      permit(a, "insights.generate");
      await db.callInsight.update({
        where: { id: uuid.parse(b.id), callId: id, institutionId },
        data: { review: z.enum(["Confirmed", "Rejected"]).parse(b.review) },
      });
      await log(id, "Insights reviewed");
      return;
    }
    if (op === "disposition") {
      const data = z
        .object({
          notes: text,
          disposition: z.enum([
            "Open",
            "Contacted",
            "Callback",
            "Interested",
            "Not interested",
            "Resolved",
          ]),
        })
        .parse(b);
      await db.call.update({ where: { id, ...scope }, data });
      await log(id, "Notes and disposition updated");
      return;
    }
    if (op === "link-lead") {
      permit(a, "leads.write");
      const leadId = uuid.parse(b.leadId);
      await db.lead.findFirstOrThrow({
        where: { id: leadId, ...scope, mergedInto: null },
      });
      await db.call.update({ where: { id, ...scope }, data: { leadId } });
      await log(id, "Linked to lead");
      await log(leadId, "Call linked");
      return;
    }
    throw new Problem("Unknown operation", 404);
  }
  if (root === "leads") {
    permit(a, "leads.write");
    const prev = id
      ? await db.lead.findFirstOrThrow({
          where: { id: uuid.parse(id), ...scope, mergedInto: null },
          include: { contact: true },
        })
      : null;
    if (op === "notes" && prev) {
      await db.leadNote.create({
        data: {
          leadId: id,
          institutionId,
          userId: a.id,
          text: text.min(1).parse(b.text),
        },
      });
      await log(id, "Note added");
      return;
    }
    if (op === "merge" && prev) {
      permit(a, "leads.assign");
      const target = uuid.parse(b.target);
      check(target !== id && b.confirm === true, "Confirm the merge", 422);
      await db.$transaction(
        async (tx) => {
          await tx.lead.findFirstOrThrow({
            where: { id: target, ...scope, mergedInto: null },
          });
          await tx.lead.update({
            where: { id, institutionId, mergedInto: null },
            data: { mergedInto: target, status: "DUPLICATE" },
          });
          await tx.leadNote.updateMany({
            where: { leadId: id, institutionId },
            data: { leadId: target },
          });
          await tx.call.updateMany({
            where: { leadId: id, institutionId },
            data: { leadId: target },
          });
          await tx.followUp.updateMany({
            where: { leadId: id, institutionId },
            data: { leadId: target },
          });
        },
        { isolationLevel: "Serializable" },
      );
      await log(target, "Merged lead " + id);
      return { id: target };
    }
    const employeeId = await owner(prev?.employeeId);
    if (op === "assign" && prev) {
      await db.lead.update({ where: { id, ...scope }, data: { employeeId } });
      await log(id, "Reassigned");
      await notify(a, "Lead assigned", "/leads/" + id, employeeId);
      return;
    }
    const d = z
      .object({
        name,
        phone: name.transform(normalize),
        email: z.email().or(z.literal("")).optional(),
        guardian: name.or(z.literal("")).optional(),
        course: name,
        source: name,
        status: z.enum(stages),
        intent: z.enum(intents),
        callId: optionalId,
      })
      .parse(b);
    const from = d.callId
      ? await db.call.findFirstOrThrow({
          where: { id: d.callId, ...scope },
          include: { contact: true },
        })
      : null;
    check(
      !from || from.contact.phone === d.phone,
      "Phone must match the call",
      422,
    );
    const fields = {
      course: d.course,
      status: d.status,
      source: d.source,
      intent: d.intent,
      employeeId,
    };
    const lead = await db.$transaction(
      async (tx) => {
        const contact = await tx.contact.findUnique({
          where: { institutionId_phone: { institutionId, phone: d.phone } },
        });
        if (prev) {
          check(
            prev.contact.phone === d.phone,
            "Phone is linked to historical calls",
            422,
          );
          if (a.can("leads.assign"))
            await tx.contact.update({
              where: { id: prev.contactId, institutionId },
              data: { name: d.name, email: d.email, guardian: d.guardian },
            });
          return tx.lead.update({ where: { id, ...scope }, data: fields });
        }
        if (contact) {
          check(
            from || a.can("calls.read_all"),
            "Contact exists. Ask your manager to link it.",
            409,
          );
          check(
            !(await tx.lead.count({
              where: { institutionId, contactId: contact.id, mergedInto: null },
            })),
            "A lead already exists for this phone. Link it instead.",
            409,
          );
        }
        const person =
          contact ||
          (await tx.contact.create({
            data: {
              institutionId,
              name: d.name,
              phone: d.phone,
              email: d.email,
              guardian: d.guardian,
            },
          }));
        const l = await tx.lead.create({
          data: { ...fields, institutionId, contactId: person.id },
        });
        if (from)
          await tx.call.update({
            where: { id: from.id, ...scope, leadId: null },
            data: { leadId: l.id },
          });
        return l;
      },
      { isolationLevel: "Serializable" },
    );
    await log(lead.id, prev ? "Lead updated" : "Enquiry created");
    if (from) await log(from.id, "Lead created");
    if (employeeId !== prev?.employeeId)
      await notify(a, "Lead assigned", "/leads/" + lead.id, employeeId);
    return { id: lead.id };
  }
  if (root === "follow-ups") {
    permit(a, "followups.manage");
    const prev = id
      ? await db.followUp.findFirstOrThrow({
          where: { ...scope, id: uuid.parse(id) },
        })
      : null;
    if (prev && (method === "DELETE" || op === "complete")) {
      await db.followUp.update({
        where: { ...scope, id },
        data:
          method === "DELETE"
            ? { status: "Cancelled", completedAt: null }
            : { status: "Completed", completedAt: new Date() },
      });
      await log(id, method === "DELETE" ? "Cancelled" : "Completed");
      return;
    }
    if (prev && op === "status") {
      const { status } = z
        .object({ status: z.enum(["Pending", "Completed", "Cancelled"]) })
        .parse(b);
      await db.followUp.update({
        where: { ...scope, id },
        data: {
          status,
          completedAt: status === "Completed" ? new Date() : null,
        },
      });
      await log(id, "Status changed to " + status);
      return;
    }
    const d = z
      .object({
        callId: optionalId,
        leadId: optionalId,
        name: name.optional(),
        phone: name.optional(),
        title: name,
        description: text,
        notes: text,
        priority: z.enum(["Normal", "High", "Low"]),
        status: z.enum(["Pending", "Completed", "Cancelled"]).optional(),
        due: z.coerce.date(),
      })
      .parse(b);
    const employeeId = await owner(prev?.employeeId);
    const fields = {
      title: d.title,
      description: d.description,
      priority: d.priority,
      due: d.due,
      notes: d.notes,
      employeeId,
      ...(d.status && {
        status: d.status,
        completedAt: d.status === "Completed" ? prev?.completedAt || new Date() : null,
      }),
    };
    if (prev) {
      await db.followUp.update({ where: { ...scope, id }, data: fields });
      await log(id, "Follow-up updated");
      return;
    }
    const call = d.callId
      ? await db.call.findFirstOrThrow({ where: { id: d.callId, ...scope } })
      : null;
    const lead = d.leadId
      ? await db.lead.findFirstOrThrow({ where: { id: d.leadId, ...scope } })
      : null;
    let contactId = call?.contactId || lead?.contactId;
    if (!contactId) {
      const phone = normalize(name.parse(d.phone));
      const person = await db.contact.findUnique({
        where: { institutionId_phone: { institutionId, phone } },
      });
      if (person && !a.can("calls.read_all"))
        check(
          (await db.call.count({
            where: { ...scope, contactId: person.id },
          })) ||
            (await db.lead.count({
              where: { ...scope, contactId: person.id },
            })),
        );
      contactId =
        person?.id ||
        (
          await db.contact.create({
            data: { phone, name: name.parse(d.name), institutionId },
          })
        ).id;
    }
    const task = await db.followUp.create({
      data: {
        ...fields,
        institutionId,
        status: "Pending",
        contactId,
        callId: call?.id,
        leadId: lead?.id || call?.leadId,
      },
    });
    for (const k of [task.id, task.leadId, task.callId])
      if (k) await log(k, "Callback scheduled");
    return { id: task.id };
  }
  throw new Problem("Unknown operation", 404);
}
