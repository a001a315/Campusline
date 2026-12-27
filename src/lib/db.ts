import { z } from "zod";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { check, options } from "./core";
import { mongoDb } from "./mongo";
const globals = globalThis as unknown as { portal?: typeof mongoDb };
export const db = (globals.portal ??= mongoDb) as any;
export const demo = process.env.DEMO_MODE === "true";
export function config() {
  const env = z
    .object({
      DATABASE_URL: z
        .string()
        .refine(
          (v) =>
            v.startsWith("mongodb://") ||
            v.startsWith("mongodb+srv://") ||
            v.startsWith("postgres"),
          "Invalid DATABASE_URL",
        ),
      APP_URL: z.string().url(),
      DEMO_MODE: z.enum(["true", "false"]),
      JOB_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),
    })
    .parse(process.env);
  check(
    demo
      ? ["localhost", "127.0.0.1"].includes(new URL(env.APP_URL).hostname)
      : env.APP_URL.startsWith("https://"),
    "Invalid environment",
    503,
  );
  return env;
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export async function hash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  return (
    salt +
    ":" +
    ((await promisify(scrypt)(password, salt, 64)) as Buffer).toString("hex")
  );
}
export async function verify(s: string, h: string) {
  const test = await hash(s, h.split(":")[0]);
  return (
    test.length === h.length &&
    timingSafeEqual(Buffer.from(test), Buffer.from(h))
  );
}
export const person = { id: true, name: true, departmentId: true } as const;
export async function actor(id: string) {
  const u = await db.user.findFirst({
    where: { id, active: true, institution: { demo } },
    include: {
      institution: true,
      userRole: { include: { role: { include: { permissions: true } } } },
    },
  });
  check(u?.userRole, "Sign in to continue", 401);
  const institutionId = u.institutionId,
    settings = options.parse(u.institution.settings);
  const permissions = u.userRole.role.permissions
    .map((p) => p.name)
    .filter(
      (p) =>
        settings.downloads ||
        !p.startsWith("recordings.") ||
        p === "recordings.play",
    );
  const can = (p: string) => permissions.includes(p),
    scope = {
      institutionId,
      ...(!can("calls.read_all") && { employeeId: u.id }),
    };
  return {
    id,
    name: u.name,
    role: u.userRole.role.name,
    extension: u.extension || "",
    departmentId: u.departmentId,
    notify: u.notify,
    email: u.email,
    institution: u.institution.name,
    institutionId,
    settings,
    demo,
    permissions,
    can,
    scope,
  };
}
export type Actor = Awaited<ReturnType<typeof actor>>;
export const permit = (a: Actor, p: string) => check(a.can(p));
export async function audit(
  a: Actor,
  action: string,
  resource: string,
  result = "Success",
  tx: any = db,
) {
  await tx.auditLog.create({
    data: {
      institutionId: a.institutionId,
      userId: a.id,
      resource,
      action,
      result,
    },
  });
}
export async function notify(
  a: Actor,
  title: string,
  href: string,
  userId = a.id,
  key?: string,
) {
  await db.notification.createMany({
    data: [{ institutionId: a.institutionId, userId, title, href, key }],
    skipDuplicates: true,
  });
}
export async function throttle(name: string, max: number) {
  const key = digest(name + Math.floor(Date.now() / 60000));
  const t = await db.throttle.upsert({
    where: { key },
    create: { key },
    update: { count: { increment: 1 } },
  });
  check(t.count <= max, "Too many requests. Try again in a minute.", 429);
}
