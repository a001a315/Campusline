import { db, Actor, demo } from "./db";
import { check, normalize, Problem } from "./core";
import { getConnectedUserIds, isUserMarkedOffline } from "./presence";

export type LineStatus = "Free" | "Busy" | "Offline";

export type IvrMenuItem = {
  key: "1" | "2" | "3";
  label: string;
  departmentName: string;
  prompt: string;
  extPrefix: string;
};

export const IVR_MENU: IvrMenuItem[] = [
  {
    key: "1",
    label: "Admissions",
    departmentName: "Admissions",
    prompt: "Press 1 for Admissions.",
    extPrefix: "10",
  },
  {
    key: "2",
    label: "Hostel",
    departmentName: "Hostel",
    prompt: "Press 2 for Hostel.",
    extPrefix: "20",
  },
  {
    key: "3",
    label: "Transportation",
    departmentName: "Transportation",
    prompt: "Press 3 for Transportation.",
    extPrefix: "30",
  },
];

export const IVR_GREETING =
  "Welcome to our automated enquiry desk. Press 1 for Admissions. Press 2 for Hostel. Press 3 for Transportation.";

type AgentLineState = {
  status: LineStatus;
  extension: string;
  departmentKey: "1" | "2" | "3";
  activeCallId: string | null;
  updatedAt: string;
};

type IvrState = {
  lines: Record<string, AgentLineState>;
  lastAssignedIndex: Record<string, number>;
};

const EMPTY_STATE: IvrState = {
  lines: {},
  lastAssignedIndex: {},
};

const DEMO_ASSIGNMENTS: Record<string, { key: "1" | "2" | "3"; ext: string }> =
  {
    "staff@demo.test": { key: "1", ext: "101" },
    "agent6@demo.test": { key: "1", ext: "102" },
    "agent9@demo.test": { key: "1", ext: "103" },
    "counsellor@demo.test": { key: "2", ext: "201" },
    "agent7@demo.test": { key: "2", ext: "202" },
    "agent5@demo.test": { key: "3", ext: "301" },
    "agent8@demo.test": { key: "3", ext: "302" },
  };

function readRawSettings(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...(raw as Record<string, unknown>) }
    : {};
}

function readIvrState(raw: unknown): IvrState {
  const s = readRawSettings(raw);
  const ivr = s.ivr;
  if (!ivr || typeof ivr !== "object" || Array.isArray(ivr)) {
    return { lines: {}, lastAssignedIndex: {} };
  }
  const obj = ivr as Partial<IvrState>;
  return {
    lines: obj.lines && typeof obj.lines === "object" ? { ...obj.lines } : {},
    lastAssignedIndex:
      obj.lastAssignedIndex && typeof obj.lastAssignedIndex === "object"
        ? { ...obj.lastAssignedIndex }
        : {},
  };
}

async function saveIvrState(institutionId: string, state: IvrState) {
  const inst = await db.institution.findUniqueOrThrow({
    where: { id: institutionId },
    select: { settings: true },
  });
  const merged = { ...readRawSettings(inst.settings), ivr: state };
  await db.institution.update({
    where: { id: institutionId },
    data: { settings: merged as never },
  });
}

export async function ensureIvrDepartments(institutionId: string) {
  const departments = await db.department.findMany({
    where: { institutionId },
  });
  const byName = new Map(departments.map((d) => [d.name.toLowerCase(), d]));
  const result = new Map<string, (typeof departments)[number]>();

  for (const item of IVR_MENU) {
    let dept = byName.get(item.departmentName.toLowerCase());
    if (!dept) {
      dept = await db.department.create({
        data: { institutionId, name: item.departmentName },
      });
    }
    result.set(item.key, dept);
  }
  return result;
}

async function ensureIvrLines(institutionId: string) {
  const [inst, deptMap, users] = await Promise.all([
    db.institution.findUniqueOrThrow({
      where: { id: institutionId },
      select: { name: true, settings: true },
    }),
    ensureIvrDepartments(institutionId),
    db.user.findMany({
      where: { institutionId, active: true },
      include: {
        department: true,
        userRole: { include: { role: true } },
      },
      orderBy: { email: "asc" },
    }),
  ]);

  const state = readIvrState(inst.settings);
  let dirty = false;

  const staffUsers = users.filter((u) => {
    const r = u.userRole?.role.name || "STAFF";
    return !["SUPER_ADMIN", "INSTITUTION_ADMIN", "MANAGER"].includes(r);
  });

  const deptCounters: Record<"1" | "2" | "3", number> = { "1": 1, "2": 1, "3": 1 };
  const pool = staffUsers.length ? staffUsers : users;

  for (const u of pool) {
    if (state.lines[u.id]) continue;
    const preset = demo ? DEMO_ASSIGNMENTS[u.email.toLowerCase()] : undefined;
    let key: "1" | "2" | "3" = preset?.key || "1";
    if (!preset) {
      const dn = u.department.name.toLowerCase();
      if (dn.includes("hostel")) key = "2";
      else if (dn.includes("transport")) key = "3";
      else key = "1";
    }
    const ext =
      preset?.ext ||
      u.extension ||
      `${key}0${deptCounters[key]++}`;
    state.lines[u.id] = {
      status: "Free",
      extension: ext,
      departmentKey: key,
      activeCallId: null,
      updatedAt: new Date().toISOString(),
    };
    dirty = true;
  }

  // Also ensure active call IDs are still recent/live (stale cleanup after 30 min)
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [uid, line] of Object.entries(state.lines)) {
    if (line.activeCallId && Date.parse(line.updatedAt) < cutoff) {
      state.lines[uid] = {
        ...line,
        status: "Free",
        activeCallId: null,
        updatedAt: new Date().toISOString(),
      };
      dirty = true;
    }
  }

  if (dirty) await saveIvrState(institutionId, state);
  return { institutionName: inst.name, deptMap, users: pool, state };
}

export async function getIvrOverview(institutionId: string) {
  const [{ institutionName, deptMap, users, state }, sessions] =
    await Promise.all([
      ensureIvrLines(institutionId),
      db.session.findMany({
        where: { expires: { gt: new Date() }, user: { institutionId } },
        select: { userId: true },
      }),
    ]);

  const connectedIds = getConnectedUserIds(institutionId);
  const onlineIds = new Set<string>();
  for (const s of sessions) {
    if (!isUserMarkedOffline(s.userId)) onlineIds.add(s.userId);
  }
  for (const uid of connectedIds) onlineIds.add(uid);
  const resolvedLines: Record<
    string,
    AgentLineState & { online: boolean }
  > = {};

  for (const [uid, line] of Object.entries(state.lines)) {
    const online = onlineIds.has(uid);
    const derivedStatus: LineStatus = !online
      ? "Offline"
      : line.activeCallId || line.status === "Busy"
        ? "Busy"
        : "Free";
    resolvedLines[uid] = { ...line, status: derivedStatus, online };
  }

  const departments = IVR_MENU.map((item) => {
    const dept = deptMap.get(item.key)!;
    const lines = users
      .map((u) => {
        const line = resolvedLines[u.id];
        if (!line || line.departmentKey !== item.key) return null;
        return {
          userId: u.id,
          name: u.name,
          email: u.email,
          extension: line.extension,
          status: line.status,
          online: line.online,
          activeCallId: line.activeCallId,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => a.extension.localeCompare(b.extension));

    return {
      key: item.key,
      label: item.label,
      departmentId: dept.id,
      departmentName: dept.name,
      prompt: item.prompt,
      totalLines: lines.length,
      freeLines: lines.filter((l) => l.status === "Free").length,
      busyLines: lines.filter((l) => l.status === "Busy").length,
      offlineLines: lines.filter((l) => l.status === "Offline").length,
      lines,
    };
  });

  return {
    institutionName,
    greeting: `Welcome to ${institutionName}. Press 1 for Admissions. Press 2 for Hostel. Press 3 for Transportation.`,
    demo,
    menu: IVR_MENU,
    departments,
    lines: resolvedLines,
    onlineIds: Array.from(onlineIds),
  };
}

export async function setLinePresence(
  institutionId: string,
  userId: string,
  status: LineStatus,
  activeCallId: string | null = null,
) {
  const { state } = await ensureIvrLines(institutionId);
  const current = state.lines[userId] || {
    status: "Free" as LineStatus,
    extension: "100",
    departmentKey: "1" as const,
    activeCallId: null,
    updatedAt: new Date().toISOString(),
  };
  state.lines[userId] = {
    ...current,
    status,
    activeCallId: status === "Busy" ? activeCallId : null,
    updatedAt: new Date().toISOString(),
  };
  await saveIvrState(institutionId, state);
  return state.lines[userId];
}

export async function setAgentLineStatus(
  a: Actor,
  status: LineStatus,
  activeCallId: string | null = null,
) {
  const { state } = await ensureIvrLines(a.institutionId);
  const current = state.lines[a.id] || {
    status: "Free" as LineStatus,
    extension: a.extension || "100",
    departmentKey: "1" as const,
    activeCallId: null,
    updatedAt: new Date().toISOString(),
  };
  state.lines[a.id] = {
    ...current,
    status,
    activeCallId: status === "Busy" ? activeCallId : null,
    updatedAt: new Date().toISOString(),
  };
  await saveIvrState(a.institutionId, state);
  return state.lines[a.id];
}

export async function releaseAgentLine(institutionId: string, userId: string, callId?: string) {
  const { state } = await ensureIvrLines(institutionId);
  const current = state.lines[userId];
  if (!current) return;
  if (callId && current.activeCallId && current.activeCallId !== callId) return;
  state.lines[userId] = {
    ...current,
    status: current.status === "Offline" ? "Offline" : "Free",
    activeCallId: null,
    updatedAt: new Date().toISOString(),
  };
  await saveIvrState(institutionId, state);
}

export async function routeIvrCall(
  a: Actor,
  input: { key: "1" | "2" | "3"; phone: string; name?: string },
) {
  check(demo, "Live IVR routing requires a configured MyOperator plan.", 409);
  const item = IVR_MENU.find((m) => m.key === input.key);
  if (!item) throw new Problem("Invalid IVR option. Press 1, 2, or 3.", 422);

  const phone = normalize(input.phone);
  const { institutionName, deptMap, users, state } =
    await ensureIvrLines(a.institutionId);
  const dept = deptMap.get(item.key)!;

  const deptLines = users
    .filter((u) => state.lines[u.id]?.departmentKey === item.key)
    .sort((x, y) =>
      (state.lines[x.id]?.extension || "").localeCompare(
        state.lines[y.id]?.extension || "",
      ),
    );

  const activeSessions = await db.session.findMany({
    where: { expires: { gt: new Date() }, user: { institutionId: a.institutionId } },
    select: { userId: true },
  });
  const onlineSet = new Set<string>();
  for (const s of activeSessions) {
    if (!isUserMarkedOffline(s.userId)) onlineSet.add(s.userId);
  }
  for (const uid of getConnectedUserIds(a.institutionId)) onlineSet.add(uid);

  // Prefer online Free lines first; in demo mode fall back to any non-Busy line in the department
  const onlineFree = deptLines.filter(
    (u) =>
      onlineSet.has(u.id) &&
      !state.lines[u.id]?.activeCallId &&
      state.lines[u.id]?.status !== "Busy",
  );
  const freeLines = onlineFree.length
    ? onlineFree
    : demo
      ? deptLines.filter(
          (u) =>
            !state.lines[u.id]?.activeCallId &&
            state.lines[u.id]?.status !== "Busy",
        )
      : [];

  if (!freeLines.length) {
    return {
      routed: false,
      reason: "ALL_BUSY",
      department: { id: dept.id, key: item.key, name: dept.name },
      message: `All lines in ${dept.name} are currently busy. You can schedule a callback.`,
    };
  }

  // Round-robin selection across free lines in the chosen department
  const lastIdx = state.lastAssignedIndex[item.key] ?? -1;
  const pickIdx = (lastIdx + 1) % freeLines.length;
  const agent = freeLines[pickIdx];
  const agentLine = state.lines[agent.id];

  const contact = await db.contact.upsert({
    where: {
      institutionId_phone: { institutionId: a.institutionId, phone },
    },
    create: {
      institutionId: a.institutionId,
      phone,
      name: input.name?.trim() || phone,
    },
    update: {},
  });

  const now = new Date();
  const externalId =
    "IVR-" +
    item.key +
    "-" +
    Date.now().toString(36).toUpperCase() +
    "-" +
    Math.floor(Math.random() * 900 + 100);

  const call = await db.call.create({
    data: {
      institutionId: a.institutionId,
      provider: "Demo IVR",
      account: `ivr-key-${item.key}`,
      externalId,
      contactId: contact.id,
      employeeId: agent.id,
      departmentId: dept.id,
      direction: "Incoming",
      status: "Answered",
      disposition: "Open",
      notes: `IVR Press ${item.key} → ${dept.name} (Ext ${agentLine.extension})`,
      caller: phone,
      receiver: `Ext ${agentLine.extension}`,
      startedAt: now,
      endedAt: now,
      duration: 0,
      recordingStatus: "Unavailable",
      transcriptionStatus: "UNSUPPORTED",
      syncStatus: "SYNCED",
      metadata: {
        channel: "ivr",
        dtmfKey: item.key,
        departmentName: dept.name,
        extension: agentLine.extension,
        ringing: true,
        simulated: true,
      },
    },
    include: {
      contact: true,
      employee: { select: { id: true, name: true, departmentId: true } },
      department: true,
    },
  });

  // Mark assigned line Busy and advance round-robin index
  state.lastAssignedIndex[item.key] = pickIdx;
  state.lines[agent.id] = {
    ...agentLine,
    status: "Busy",
    activeCallId: call.id,
    updatedAt: now.toISOString(),
  };
  await saveIvrState(a.institutionId, state);

  await db.activityLog.create({
    data: {
      institutionId: a.institutionId,
      userId: agent.id,
      resource: call.id,
      action: `IVR routed (Press ${item.key} · ${dept.name}) to ${agent.name} · Ext ${agentLine.extension}`,
    },
  });

  return {
    routed: true,
    call,
    department: { id: dept.id, key: item.key, name: dept.name },
    agent: {
      id: agent.id,
      name: agent.name,
      email: agent.email,
      extension: agentLine.extension,
    },
    message: `Connecting to ${dept.name} · ${agent.name} (Ext ${agentLine.extension}) at ${institutionName}.`,
  };
}

export async function getIncomingRingingCall(a: Actor) {
  const { state } = await ensureIvrLines(a.institutionId);
  const myLine = state.lines[a.id];
  if (!myLine?.activeCallId) return null;
  const call = await db.call.findFirst({
    where: {
      id: myLine.activeCallId,
      employeeId: a.id,
      institutionId: a.institutionId,
    },
    include: {
      contact: true,
      employee: { select: { id: true, name: true, departmentId: true } },
      department: true,
    },
  });
  if (!call) return null;
  const meta = (call.metadata || {}) as Record<string, unknown>;
  if (!meta.ringing) return null;
  return call;
}

export async function answerIncomingCall(a: Actor, callId: string) {
  const call = await db.call.findFirstOrThrow({
    where: { id: callId, ...a.scope },
    include: {
      contact: true,
      employee: { select: { id: true, name: true, departmentId: true } },
      department: true,
    },
  });
  const meta = (call.metadata || {}) as Record<string, unknown>;
  const updated = await db.call.update({
    where: { id: call.id },
    data: {
      startedAt: new Date(),
      status: "Answered",
      metadata: { ...meta, ringing: false, answeredAt: new Date().toISOString() },
    },
    include: {
      contact: true,
      employee: { select: { id: true, name: true, departmentId: true } },
      department: true,
    },
  });
  await db.activityLog.create({
    data: {
      institutionId: a.institutionId,
      userId: a.id,
      resource: call.id,
      action: "IVR call answered by employee",
    },
  });
  return updated;
}

export async function endIvrDemoCall(a: Actor, callId: string) {
  check(demo, "Demo IVR controls are only available in Demo Mode.", 409);
  const call = await db.call.findFirstOrThrow({
    where: {
      id: callId,
      institutionId: a.institutionId,
      provider: "Demo IVR",
    },
  });
  const meta = (call.metadata || {}) as Record<string, unknown>;
  const duration = Math.max(
    1,
    Math.min(3600, Math.round((Date.now() - +call.startedAt) / 1000)),
  );
  await db.call.update({
    where: { id: call.id },
    data: {
      status: "Answered",
      disposition: call.disposition === "Open" ? "Contacted" : call.disposition,
      duration,
      endedAt: new Date(+call.startedAt + duration * 1000),
      metadata: { ...meta, ringing: false },
    },
  });
  await releaseAgentLine(a.institutionId, call.employeeId, call.id);
  return { ok: true };
}

export async function transferCallToDepartment(
  a: Actor,
  callId: string,
  targetKey: "1" | "2" | "3",
) {
  const item = IVR_MENU.find((m) => m.key === targetKey);
  if (!item) throw new Problem("Invalid target department", 422);
  const call = await db.call.findFirstOrThrow({
    where: { id: callId, ...a.scope },
    include: { contact: true },
  });
  const { deptMap, users, state } = await ensureIvrLines(a.institutionId);
  const dept = deptMap.get(item.key)!;

  const freeLines = users
    .filter(
      (u) => u.id !== a.id && state.lines[u.id]?.departmentKey === item.key && state.lines[u.id]?.status === "Free",
    )
    .sort((x, y) =>
      (state.lines[x.id]?.extension || "").localeCompare(
        state.lines[y.id]?.extension || "",
      ),
    );

  if (!freeLines.length) {
    throw new Problem(
      `No free line available in ${dept.name} right now.`,
      409,
    );
  }

  const nextAgent = freeLines[0];
  const nextLine = state.lines[nextAgent.id];
  const myLine = state.lines[a.id];
  const meta = (call.metadata || {}) as Record<string, unknown>;
  const now = new Date();

  const updated = await db.call.update({
    where: { id: call.id },
    data: {
      employeeId: nextAgent.id,
      departmentId: dept.id,
      receiver: `Ext ${nextLine.extension}`,
      metadata: {
        ...meta,
        dtmfKey: item.key,
        departmentName: dept.name,
        extension: nextLine.extension,
        ringing: true,
        transferredFrom: a.name,
      },
    },
    include: {
      contact: true,
      employee: { select: { id: true, name: true, departmentId: true } },
      department: true,
    },
  });

  if (myLine) {
    state.lines[a.id] = {
      ...myLine,
      status: myLine.status === "Offline" ? "Offline" : "Free",
      activeCallId: null,
      updatedAt: now.toISOString(),
    };
  }
  state.lines[nextAgent.id] = {
    ...nextLine,
    status: "Busy",
    activeCallId: call.id,
    updatedAt: now.toISOString(),
  };
  await saveIvrState(a.institutionId, state);

  await db.activityLog.create({
    data: {
      institutionId: a.institutionId,
      userId: a.id,
      resource: call.id,
      action: `Transferred to ${dept.name} · ${nextAgent.name} (Ext ${nextLine.extension})`,
    },
  });

  return {
    call: updated,
    department: dept.name,
    agent: nextAgent.name,
    extension: nextLine.extension,
  };
}

export async function queueIvrCallback(
  a: Actor,
  input: { key: "1" | "2" | "3"; phone: string; name?: string; note?: string },
) {
  const item = IVR_MENU.find((m) => m.key === input.key);
  if (!item) throw new Problem("Invalid IVR department", 422);
  const phone = normalize(input.phone);
  const { deptMap, users, state } = await ensureIvrLines(a.institutionId);
  const dept = deptMap.get(item.key)!;
  const deptAgent =
    users.find((u) => state.lines[u.id]?.departmentKey === item.key) || users[0];

  const contact = await db.contact.upsert({
    where: { institutionId_phone: { institutionId: a.institutionId, phone } },
    create: {
      institutionId: a.institutionId,
      phone,
      name: input.name?.trim() || phone,
    },
    update: {},
  });

  const task = await db.followUp.create({
    data: {
      institutionId: a.institutionId,
      contactId: contact.id,
      employeeId: deptAgent.id,
      title: `IVR callback · ${dept.name}`,
      description: input.note || `Caller requested callback for ${dept.name} (Press ${item.key}).`,
      priority: "High",
      status: "Pending",
      due: new Date(Date.now() + 15 * 60 * 1000),
    },
  });
  return { id: task.id, department: dept.name, assignedTo: deptAgent.name };
}
