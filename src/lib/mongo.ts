import { randomUUID } from "node:crypto";
import { MongoClient, Db, Collection, Document, Filter } from "mongodb";

type Rec = Record<string, any>;

const COLLECTIONS = [
  "institution",
  "department",
  "user",
  "role",
  "permission",
  "userRole",
  "session",
  "contact",
  "call",
  "recording",
  "transcript",
  "transcriptSegment",
  "callInsight",
  "lead",
  "leadNote",
  "followUp",
  "activityLog",
  "integrationConfiguration",
  "webhookEvent",
  "backgroundJob",
  "syncJob",
  "exportJob",
  "auditLog",
  "notification",
  "heartbeat",
  "throttle",
] as const;

type ModelName = (typeof COLLECTIONS)[number];

const COLL_NAME: Record<ModelName, string> = {
  institution: "Institution",
  department: "Department",
  user: "User",
  role: "Role",
  permission: "Permission",
  userRole: "UserRole",
  session: "Session",
  contact: "Contact",
  call: "Call",
  recording: "Recording",
  transcript: "Transcript",
  transcriptSegment: "TranscriptSegment",
  callInsight: "CallInsight",
  lead: "Lead",
  leadNote: "LeadNote",
  followUp: "FollowUp",
  activityLog: "ActivityLog",
  integrationConfiguration: "IntegrationConfiguration",
  webhookEvent: "WebhookEvent",
  backgroundJob: "BackgroundJob",
  syncJob: "SyncJob",
  exportJob: "ExportJob",
  auditLog: "AuditLog",
  notification: "Notification",
  heartbeat: "Heartbeat",
  throttle: "Throttle",
};

// Relation metadata for includes, selects, _count, and nested filters
type RelDef = {
  model: ModelName;
  type: "one" | "many" | "m2m";
  localField: string;
  foreignField: string;
  join?: string;
};

const RELATIONS: Partial<Record<ModelName, Record<string, RelDef>>> = {
  department: {
    institution: { model: "institution", type: "one", localField: "institutionId", foreignField: "id" },
    users: { model: "user", type: "many", localField: "id", foreignField: "departmentId" },
    calls: { model: "call", type: "many", localField: "id", foreignField: "departmentId" },
  },
  user: {
    institution: { model: "institution", type: "one", localField: "institutionId", foreignField: "id" },
    department: { model: "department", type: "one", localField: "departmentId", foreignField: "id" },
    userRole: { model: "userRole", type: "one", localField: "id", foreignField: "userId" },
    calls: { model: "call", type: "many", localField: "id", foreignField: "employeeId" },
    leads: { model: "lead", type: "many", localField: "id", foreignField: "employeeId" },
    followUps: { model: "followUp", type: "many", localField: "id", foreignField: "employeeId" },
  },
  role: {
    permissions: { model: "permission", type: "m2m", localField: "permissionIds", foreignField: "id" },
    userRoles: { model: "userRole", type: "many", localField: "id", foreignField: "roleId" },
  },
  userRole: {
    user: { model: "user", type: "one", localField: "userId", foreignField: "id" },
    role: { model: "role", type: "one", localField: "roleId", foreignField: "id" },
  },
  session: {
    user: { model: "user", type: "one", localField: "userId", foreignField: "id" },
  },
  contact: {
    institution: { model: "institution", type: "one", localField: "institutionId", foreignField: "id" },
    calls: { model: "call", type: "many", localField: "id", foreignField: "contactId" },
    leads: { model: "lead", type: "many", localField: "id", foreignField: "contactId" },
    followUps: { model: "followUp", type: "many", localField: "id", foreignField: "contactId" },
  },
  call: {
    institution: { model: "institution", type: "one", localField: "institutionId", foreignField: "id" },
    contact: { model: "contact", type: "one", localField: "contactId", foreignField: "id" },
    employee: { model: "user", type: "one", localField: "employeeId", foreignField: "id" },
    department: { model: "department", type: "one", localField: "departmentId", foreignField: "id" },
    lead: { model: "lead", type: "one", localField: "leadId", foreignField: "id" },
    recording: { model: "recording", type: "one", localField: "id", foreignField: "callId" },
    transcripts: { model: "transcript", type: "many", localField: "id", foreignField: "callId" },
    callInsights: { model: "callInsight", type: "many", localField: "id", foreignField: "callId" },
    followUps: { model: "followUp", type: "many", localField: "id", foreignField: "callId" },
  },
  recording: {
    call: { model: "call", type: "one", localField: "callId", foreignField: "id" },
  },
  transcript: {
    call: { model: "call", type: "one", localField: "callId", foreignField: "id" },
    transcriptSegments: { model: "transcriptSegment", type: "many", localField: "id", foreignField: "transcriptId" },
    callInsights: { model: "callInsight", type: "many", localField: "id", foreignField: "transcriptId" },
  },
  callInsight: {
    call: { model: "call", type: "one", localField: "callId", foreignField: "id" },
    transcript: { model: "transcript", type: "one", localField: "transcriptId", foreignField: "id" },
  },
  lead: {
    contact: { model: "contact", type: "one", localField: "contactId", foreignField: "id" },
    employee: { model: "user", type: "one", localField: "employeeId", foreignField: "id" },
    calls: { model: "call", type: "many", localField: "id", foreignField: "leadId" },
    leadNotes: { model: "leadNote", type: "many", localField: "id", foreignField: "leadId" },
    followUps: { model: "followUp", type: "many", localField: "id", foreignField: "leadId" },
  },
  leadNote: {
    lead: { model: "lead", type: "one", localField: "leadId", foreignField: "id" },
    user: { model: "user", type: "one", localField: "userId", foreignField: "id" },
  },
  followUp: {
    contact: { model: "contact", type: "one", localField: "contactId", foreignField: "id" },
    lead: { model: "lead", type: "one", localField: "leadId", foreignField: "id" },
    call: { model: "call", type: "one", localField: "callId", foreignField: "id" },
    employee: { model: "user", type: "one", localField: "employeeId", foreignField: "id" },
  },
  activityLog: {
    user: { model: "user", type: "one", localField: "userId", foreignField: "id" },
  },
  auditLog: {
    user: { model: "user", type: "one", localField: "userId", foreignField: "id" },
  },
  backgroundJob: {
    syncJob: { model: "syncJob", type: "one", localField: "id", foreignField: "jobId" },
    exportJob: { model: "exportJob", type: "one", localField: "id", foreignField: "jobId" },
    user: { model: "user", type: "one", localField: "userId", foreignField: "id" },
  },
  syncJob: {
    job: { model: "backgroundJob", type: "one", localField: "jobId", foreignField: "id" },
  },
  exportJob: {
    job: { model: "backgroundJob", type: "one", localField: "jobId", foreignField: "id" },
  },
};

function prismaError(code: string, message: string) {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isPlainObject(v: unknown): v is Rec {
  return (
    v !== null &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    !(v instanceof Date) &&
    !(v instanceof RegExp)
  );
}

function flattenCompoundUnique(where: Rec): Rec {
  const out: Rec = {};
  for (const [k, v] of Object.entries(where)) {
    if (
      isPlainObject(v) &&
      (k === "institutionId_phone" ||
        k === "institutionId_name" ||
        k === "institutionId_provider" ||
        k === "institutionId_provider_account_externalId" ||
        k === "callId_version")
    ) {
      Object.assign(out, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

let clientPromise: Promise<Db> | null = null;
let rawClient: MongoClient | null = null;

function getDb(): Promise<Db> {
  if (!clientPromise) {
    const uri = process.env.DATABASE_URL || "mongodb://127.0.0.1:27017/startsmart";
    clientPromise = (async () => {
      rawClient = new MongoClient(uri);
      await rawClient.connect();
      const dbName = new URL(uri).pathname.replace(/^\//, "") || "startsmart";
      const d = rawClient.db(dbName);
      // Ensure key unique indexes once
      await Promise.all([
        d.collection("User").createIndex({ email: 1 }, { unique: true }),
        d.collection("Role").createIndex({ name: 1 }, { unique: true }),
        d.collection("Permission").createIndex({ name: 1 }, { unique: true }),
        d.collection("Session").createIndex({ token: 1 }, { unique: true }),
        d.collection("Department").createIndex({ institutionId: 1, name: 1 }, { unique: true }),
        d.collection("Contact").createIndex({ institutionId: 1, phone: 1 }, { unique: true }),
        d.collection("Call").createIndex({ institutionId: 1, provider: 1, account: 1, externalId: 1 }, { unique: true }),
        d.collection("Call").createIndex({ institutionId: 1, startedAt: -1 }),
        d.collection("Call").createIndex({ institutionId: 1, employeeId: 1, startedAt: -1 }),
        d.collection("Recording").createIndex({ callId: 1 }, { unique: true }),
        d.collection("Transcript").createIndex({ callId: 1, version: 1 }, { unique: true }),
        d.collection("UserRole").createIndex({ userId: 1 }, { unique: true }),
        d.collection("Heartbeat").createIndex({ name: 1 }, { unique: true }),
        d.collection("Throttle").createIndex({ key: 1 }, { unique: true }),
        d.collection("SyncJob").createIndex({ jobId: 1 }, { unique: true }),
        d.collection("ExportJob").createIndex({ jobId: 1 }, { unique: true }),
        d.collection("IntegrationConfiguration").createIndex({ institutionId: 1, provider: 1 }, { unique: true }),
        d.collection("BackgroundJob").createIndex({ dedupe: 1 }, { unique: true, sparse: true }),
        d.collection("Notification").createIndex({ key: 1 }, { unique: true, sparse: true }),
      ]);
      return d;
    })();
  }
  return clientPromise;
}

async function col(model: ModelName): Promise<Collection<Document>> {
  const d = await getDb();
  return d.collection(COLL_NAME[model]);
}

function stripMongo(doc: Document | null): Rec | null {
  if (!doc) return null;
  const out: Rec = { ...doc };
  delete out._id;
  return out;
}

async function buildFilter(model: ModelName, rawWhere: Rec | undefined): Promise<Filter<Document>> {
  if (!rawWhere) return {};
  const where = flattenCompoundUnique(rawWhere);
  const rels = RELATIONS[model] || {};
  const ands: Filter<Document>[] = [];

  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (k === "AND") {
      const list = Array.isArray(v) ? v : [v];
      for (const item of list) {
        const sub = await buildFilter(model, item);
        if (Object.keys(sub).length) ands.push(sub);
      }
      continue;
    }
    if (k === "OR") {
      const list = Array.isArray(v) ? v : [];
      const parts = await Promise.all(list.map((item) => buildFilter(model, item)));
      if (parts.length) ands.push({ $or: parts });
      continue;
    }
    if (k === "NOT") {
      const sub = await buildFilter(model, v as Rec);
      if (Object.keys(sub).length) ands.push({ $nor: [sub] });
      continue;
    }

    const rel = rels[k];
    if (rel && isPlainObject(v)) {
      if (rel.type === "many") {
        const some = v.some;
        const none = v.none;
        const every = v.every;
        if (some) {
          const targetFilter = await buildFilter(rel.model, some);
          const matched = await (await col(rel.model)).distinct(rel.foreignField, targetFilter);
          ands.push({ [rel.localField]: { $in: matched } });
        }
        if (none) {
          const targetFilter = await buildFilter(rel.model, none);
          const matched = await (await col(rel.model)).distinct(rel.foreignField, targetFilter);
          ands.push({ [rel.localField]: { $nin: matched } });
        }
        if (every) {
          const targetFilter = await buildFilter(rel.model, { NOT: every });
          const matched = await (await col(rel.model)).distinct(rel.foreignField, targetFilter);
          ands.push({ [rel.localField]: { $nin: matched } });
        }
      } else if (rel.type === "m2m") {
        const targetFilter = await buildFilter(rel.model, v.some || v);
        const matched = await (await col(rel.model)).distinct(rel.foreignField, targetFilter);
        ands.push({ [rel.localField]: { $in: matched } });
      } else {
        const targetFilter = await buildFilter(rel.model, v);
        const matched = await (await col(rel.model)).distinct(rel.foreignField, targetFilter);
        ands.push({ [rel.localField]: { $in: matched } });
      }
      continue;
    }

    if (v === null) {
      ands.push({ [k]: null });
      continue;
    }

    if (isPlainObject(v)) {
      const cond: Rec = {};
      if ("equals" in v) cond.$eq = v.equals;
      if ("in" in v) cond.$in = v.in;
      if ("notIn" in v) cond.$nin = v.notIn;
      if ("gt" in v) cond.$gt = v.gt;
      if ("gte" in v) cond.$gte = v.gte;
      if ("lt" in v) cond.$lt = v.lt;
      if ("lte" in v) cond.$lte = v.lte;
      if ("not" in v) {
        if (v.not === null) cond.$ne = null;
        else if (isPlainObject(v.not)) {
          if ("equals" in v.not) cond.$ne = v.not.equals;
        } else cond.$ne = v.not;
      }
      if ("contains" in v) {
        const flags = v.mode === "insensitive" ? "i" : "";
        cond.$regex = new RegExp(escapeRegex(String(v.contains)), flags);
      }
      if ("startsWith" in v) {
        const flags = v.mode === "insensitive" ? "i" : "";
        cond.$regex = new RegExp("^" + escapeRegex(String(v.startsWith)), flags);
      }
      if (Object.keys(cond).length) ands.push({ [k]: cond });
      continue;
    }

    ands.push({ [k]: v });
  }

  if (!ands.length) return {};
  if (ands.length === 1) return ands[0];
  return { $and: ands };
}

function buildSort(orderBy: any): Record<string, 1 | -1> | undefined {
  if (!orderBy) return undefined;
  const list = Array.isArray(orderBy) ? orderBy : [orderBy];
  const sort: Record<string, 1 | -1> = {};
  for (const item of list) {
    for (const [k, dir] of Object.entries(item)) {
      if (dir === "asc" || dir === "desc") {
        sort[k] = dir === "asc" ? 1 : -1;
      }
    }
  }
  return Object.keys(sort).length ? sort : undefined;
}

function applyFieldProjection(doc: Rec, select?: Rec, omit?: Rec): Rec {
  if (select) {
    const out: Rec = {};
    for (const [k, v] of Object.entries(select)) {
      if (v) out[k] = doc[k];
    }
    return out;
  }
  if (omit) {
    const out: Rec = { ...doc };
    for (const [k, v] of Object.entries(omit)) {
      if (v) delete out[k];
    }
    return out;
  }
  return doc;
}

async function hydrateDoc(model: ModelName, raw: Rec, args: Rec = {}): Promise<Rec> {
  const rels = RELATIONS[model] || {};
  const include: Rec | undefined = args.include;
  const select: Rec | undefined = args.select;
  const omit: Rec | undefined = args.omit;

  const base = applyFieldProjection(raw, select, omit);
  const spec = select || include;

  if (spec) {
    for (const [key, val] of Object.entries(spec)) {
      if (!val) continue;
      if (key === "_count" && isPlainObject(val) && isPlainObject(val.select)) {
        const counts: Rec = {};
        for (const [relName, relArg] of Object.entries(val.select)) {
          if (!relArg) continue;
          const rel = rels[relName];
          if (!rel) continue;
          const subWhere = isPlainObject(relArg) && relArg.where ? relArg.where : {};
          const f = await buildFilter(rel.model, {
            ...subWhere,
            [rel.foreignField]: raw[rel.localField],
          });
          counts[relName] = await (await col(rel.model)).countDocuments(f);
        }
        base._count = counts;
        continue;
      }
      const rel = rels[key];
      if (!rel) continue;
      const subArgs: Rec = isPlainObject(val) ? val : {};
      if (rel.type === "m2m") {
        const ids: string[] = Array.isArray(raw[rel.localField]) ? raw[rel.localField] : [];
        const f = await buildFilter(rel.model, {
          ...(subArgs.where || {}),
          [rel.foreignField]: { in: ids },
        });
        const items = (await (await col(rel.model)).find(f).toArray()).map((d) => stripMongo(d)!);
        base[key] = await Promise.all(items.map((x) => hydrateDoc(rel.model, x, subArgs)));
      } else if (rel.type === "one") {
        const fk = raw[rel.localField];
        if (fk == null) {
          base[key] = null;
          continue;
        }
        const f = await buildFilter(rel.model, {
          ...(subArgs.where || {}),
          [rel.foreignField]: fk,
        });
        const found = stripMongo(await (await col(rel.model)).findOne(f));
        base[key] = found ? await hydrateDoc(rel.model, found, subArgs) : null;
      } else {
        const f = await buildFilter(rel.model, {
          ...(subArgs.where || {}),
          [rel.foreignField]: raw[rel.localField],
        });
        let cursor = (await col(rel.model)).find(f);
        const sort = buildSort(subArgs.orderBy);
        if (sort) cursor = cursor.sort(sort);
        if (subArgs.skip) cursor = cursor.skip(subArgs.skip);
        if (subArgs.take) cursor = cursor.limit(subArgs.take);
        const items = (await cursor.toArray()).map((d) => stripMongo(d)!);
        base[key] = await Promise.all(items.map((x) => hydrateDoc(rel.model, x, subArgs)));
      }
    }
  }
  return base;
}

function defaultFields(model: ModelName, data: Rec): Rec {
  const now = new Date();
  const doc: Rec = {
    id: data.id || randomUUID(),
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now,
  };
  if (model === "institution") {
    doc.demo = false;
    doc.settings = {};
  } else if (model === "user") {
    doc.active = true;
    doc.notify = true;
  } else if (model === "call") {
    doc.disposition = "Open";
    doc.notes = "";
    doc.transcriptionStatus = "PENDING";
    doc.syncStatus = "SYNCED";
  } else if (model === "transcript") {
    doc.text = "";
  } else if (model === "callInsight") {
    doc.review = "Unreviewed";
  } else if (model === "followUp") {
    doc.description = "";
    doc.notes = "";
  } else if (model === "backgroundJob") {
    doc.status = "QUEUED";
    doc.attempts = 0;
    doc.progress = 0;
    doc.runAt = now;
  } else if (model === "syncJob") {
    doc.count = 0;
  } else if (model === "auditLog") {
    doc.result = "Success";
  } else if (model === "notification") {
    doc.read = false;
  } else if (model === "throttle") {
    doc.count = 1;
  }
  return doc;
}

function makeDelegate(model: ModelName) {
  const prepareCreate = async (rawData: Rec): Promise<{ doc: Rec; after: Array<(id: string) => Promise<void>> }> => {
    const data: Rec = { ...rawData };
    const after: Array<(id: string) => Promise<void>> = [];
    const rels = RELATIONS[model] || {};

    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) {
        delete data[k];
        continue;
      }
      const rel = rels[k];
      if (!rel || !isPlainObject(v)) continue;
      delete data[k];
      if (rel.type === "m2m" && Array.isArray(v.connectOrCreate)) {
        const targetIds: string[] = [];
        const c = await col(rel.model);
        for (const item of v.connectOrCreate) {
          const f = await buildFilter(rel.model, item.where);
          let found = stripMongo(await c.findOne(f));
          if (!found) {
            const res = await makeDelegate(rel.model).create({ data: item.create });
            found = res;
          }
          targetIds.push(found.id);
        }
        data[rel.localField] = targetIds;
      } else if (v.create) {
        after.push(async (parentId) => {
          await makeDelegate(rel.model).create({
            data: { ...v.create, [rel.foreignField]: parentId },
          });
        });
      }
    }

    const doc = { ...defaultFields(model, data), ...data };
    return { doc, after };
  };

  const applyNestedUpdates = async (parentDoc: Rec, rawData: Rec) => {
    const set: Rec = { updatedAt: new Date() };
    const inc: Rec = {};
    const rels = RELATIONS[model] || {};
    const after: Array<() => Promise<void>> = [];

    for (const [k, v] of Object.entries(rawData)) {
      if (v === undefined) continue;
      const rel = rels[k];
      if (rel && isPlainObject(v)) {
        if (v.update) {
          after.push(async () => {
            await makeDelegate(rel.model).updateMany({
              where: { [rel.foreignField]: parentDoc[rel.localField] },
              data: v.update,
            });
          });
        } else if (v.upsert) {
          after.push(async () => {
            const existing = await makeDelegate(rel.model).findFirst({
              where: { [rel.foreignField]: parentDoc[rel.localField] },
            });
            if (existing) {
              await makeDelegate(rel.model).update({
                where: { id: existing.id },
                data: v.upsert.update,
              });
            } else {
              await makeDelegate(rel.model).create({
                data: { ...v.upsert.create, [rel.foreignField]: parentDoc[rel.localField] },
              });
            }
          });
        }
        continue;
      }
      if (isPlainObject(v) && "increment" in v) {
        inc[k] = v.increment;
      } else if (isPlainObject(v) && "decrement" in v) {
        inc[k] = -v.decrement;
      } else {
        set[k] = v;
      }
    }

    const updateDoc: Rec = { $set: set };
    if (Object.keys(inc).length) updateDoc.$inc = inc;
    return { updateDoc, after };
  };

  const delegate = {
    async findFirst(args: Rec = {}) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      const sort = buildSort(args.orderBy);
      let cursor = c.find(f);
      if (sort) cursor = cursor.sort(sort);
      cursor = cursor.limit(1);
      const docs = await cursor.toArray();
      const doc = stripMongo(docs[0] || null);
      return doc ? hydrateDoc(model, doc, args) : null;
    },

    async findFirstOrThrow(args: Rec = {}) {
      const found = await delegate.findFirst(args);
      if (!found) throw prismaError("P2025", `No ${COLL_NAME[model]} found`);
      return found;
    },

    async findUnique(args: Rec = {}) {
      return delegate.findFirst(args);
    },

    async findUniqueOrThrow(args: Rec = {}) {
      return delegate.findFirstOrThrow(args);
    },

    async findMany(args: Rec = {}) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      let cursor = c.find(f);
      const sort = buildSort(args.orderBy);
      if (sort) cursor = cursor.sort(sort);
      if (args.skip) cursor = cursor.skip(args.skip);
      if (args.take && !args.distinct) cursor = cursor.limit(args.take);
      let items = (await cursor.toArray()).map((d) => stripMongo(d)!);
      if (args.distinct && Array.isArray(args.distinct)) {
        const seen = new Set<string>();
        items = items.filter((it) => {
          const key = args.distinct.map((fName: string) => String(it[fName])).join("|");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        if (args.take) items = items.slice(0, args.take);
      }
      return Promise.all(items.map((x) => hydrateDoc(model, x, args)));
    },

    async count(args: Rec = {}) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      return c.countDocuments(f);
    },

    async create(args: Rec) {
      const c = await col(model);
      const { doc, after } = await prepareCreate(args.data || {});
      try {
        await c.insertOne(doc as Document);
      } catch (e: any) {
        if (e?.code === 11000) throw prismaError("P2002", "Duplicate record");
        throw e;
      }
      for (const fn of after) await fn(doc.id);
      return hydrateDoc(model, doc, args);
    },

    async createMany(args: Rec) {
      const list: Rec[] = args.data || [];
      if (!list.length) return { count: 0 };
      const c = await col(model);
      const docs = list.map((d) => {
        const clean: Rec = {};
        for (const [k, v] of Object.entries(d)) {
          if (v !== undefined) clean[k] = v;
        }
        return { ...defaultFields(model, clean), ...clean };
      });
      if (args.skipDuplicates) {
        try {
          const r = await c.insertMany(docs as Document[], { ordered: false });
          return { count: r.insertedCount };
        } catch (e: any) {
          if (e?.code === 11000 || e?.writeErrors) {
            return { count: e?.result?.insertedCount || 0 };
          }
          throw e;
        }
      }
      const r = await c.insertMany(docs as Document[]);
      return { count: r.insertedCount };
    },

    async update(args: Rec) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      const existing = stripMongo(await c.findOne(f));
      if (!existing) throw prismaError("P2025", `No ${COLL_NAME[model]} found`);
      const { updateDoc, after } = await applyNestedUpdates(existing, args.data || {});
      try {
        await c.updateOne({ id: existing.id }, updateDoc);
      } catch (e: any) {
        if (e?.code === 11000) throw prismaError("P2002", "Duplicate record");
        throw e;
      }
      for (const fn of after) await fn();
      const refreshed = stripMongo(await c.findOne({ id: existing.id }))!;
      return hydrateDoc(model, refreshed, args);
    },

    async updateMany(args: Rec) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      const set: Rec = { updatedAt: new Date() };
      for (const [k, v] of Object.entries(args.data || {})) {
        if (v !== undefined) set[k] = v;
      }
      const r = await c.updateMany(f, { $set: set });
      return { count: r.modifiedCount };
    },

    async upsert(args: Rec) {
      const existing = await delegate.findFirst({ where: args.where });
      if (existing) {
        return delegate.update({
          where: { id: existing.id },
          data: args.update || {},
          include: args.include,
          select: args.select,
        });
      }
      try {
        return await delegate.create({
          data: args.create || {},
          include: args.include,
          select: args.select,
        });
      } catch (e: any) {
        if (e?.code === "P2002") {
          const retry = await delegate.findFirst({ where: args.where });
          if (retry) {
            return delegate.update({
              where: { id: retry.id },
              data: args.update || {},
              include: args.include,
              select: args.select,
            });
          }
        }
        throw e;
      }
    },

    async delete(args: Rec) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      const existing = stripMongo(await c.findOne(f));
      if (!existing) throw prismaError("P2025", `No ${COLL_NAME[model]} found`);
      await c.deleteOne({ id: existing.id });
      return existing;
    },

    async deleteMany(args: Rec = {}) {
      const c = await col(model);
      const f = await buildFilter(model, args.where);
      const r = await c.deleteMany(f);
      return { count: r.deletedCount };
    },

    async aggregate(args: Rec = {}) {
      const rows = await delegate.findMany({ where: args.where });
      const out: Rec = {};
      if (args._avg) {
        out._avg = {};
        for (const field of Object.keys(args._avg)) {
          const nums = rows.map((r) => r[field]).filter((x) => typeof x === "number");
          out._avg[field] = nums.length
            ? nums.reduce((a, b) => a + b, 0) / nums.length
            : null;
        }
      }
      if (args._sum) {
        out._sum = {};
        for (const field of Object.keys(args._sum)) {
          const nums = rows.map((r) => r[field]).filter((x) => typeof x === "number");
          out._sum[field] = nums.length ? nums.reduce((a, b) => a + b, 0) : null;
        }
      }
      if (args._count) out._count = rows.length;
      return out;
    },

    async groupBy(args: Rec) {
      const by: string[] = args.by || [];
      const rows = await delegate.findMany({ where: args.where });
      const map = new Map<string, Rec>();
      for (const r of rows) {
        const key = JSON.stringify(by.map((f) => r[f]));
        let bucket = map.get(key);
        if (!bucket) {
          bucket = { _count: 0 };
          for (const f of by) bucket[f] = r[f];
          map.set(key, bucket);
        }
        bucket._count++;
      }
      return Array.from(map.values());
    },
  };

  return delegate;
}

const delegates = Object.fromEntries(
  COLLECTIONS.map((m) => [m, makeDelegate(m)]),
) as { [K in ModelName]: ReturnType<typeof makeDelegate> };

export const mongoDb = {
  ...delegates,
  async $queryRaw() {
    throw new Error("Raw SQL is not supported on MongoDB");
  },
  async $transaction<T>(input: ((tx: typeof mongoDb) => Promise<T>) | Promise<any>[]) {
    if (typeof input === "function") {
      return input(mongoDb);
    }
    return Promise.all(input);
  },
  async $disconnect() {
    if (rawClient) {
      await rawClient.close();
      rawClient = null;
      clientPromise = null;
    }
  },
  async ping() {
    const d = await getDb();
    await d.command({ ping: 1 });
  },
  async claimJob(demo: boolean) {
    const now = new Date();
    const insts = await (await col("institution"))
      .find({ demo })
      .project({ id: 1 })
      .toArray();
    const instIds = insts.map((x) => x.id);
    if (!instIds.length) return null;
    const stale = new Date(Date.now() - 5 * 60 * 1000);
    const res = await (await col("backgroundJob")).findOneAndUpdate(
      {
        institutionId: { $in: instIds },
        $or: [
          { status: { $in: ["QUEUED", "RETRYING"] }, runAt: { $lte: now } },
          { status: "PROCESSING", lockedAt: { $lt: stale } },
        ],
      },
      {
        $set: { status: "PROCESSING", lockedAt: now, updatedAt: now },
        $inc: { attempts: 1 },
      },
      {
        sort: { runAt: 1 },
        returnDocument: "after",
      },
    );
    return stripMongo(res || null);
  },
};
