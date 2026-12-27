import "dotenv/config";
import { randomUUID as uuid } from "node:crypto";
import { db, hash, demo, config } from "../src/lib/db";
import { check, grants, roles, stages } from "../src/lib/core";
import {
  sample,
  hindi,
  mockInsight,
  insight,
} from "../src/lib/integrations/insights";
async function main() {
  config();
  const live = !demo;
  check(
    !live ||
      (process.argv.includes("--bootstrap") &&
        process.env.ADMIN_EMAIL &&
        process.env.ADMIN_PASSWORD &&
        process.env.ADMIN_PASSWORD.length >= 16 &&
        process.env.INSTITUTION_NAME),
    "Use bootstrap for live deployment",
  );
  check(!(await db.institution.count()), "Database already initialized");
  const institutionId = uuid(),
    iid = { institutionId };
  let seed = 7;
  const rand = (n: number) => {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((n * seed) / 2147483647);
  };
  const list = <T>(n: number, f: (i: number) => T) =>
    Array.from({ length: n }, (_, i) => f(i));
  const stamp = (minutes: number) => new Date(Date.now() + minutes * 60000);
  const password = await hash(
    live ? process.env.ADMIN_PASSWORD! : "Campus-demo-2026",
  );
  const details = insight.parse(await mockInsight.generate(sample));
  await db.$transaction(
    async (t) => {
      await t.institution.create({
        data: {
          id: institutionId,
          demo,
          name: live ? process.env.INSTITUTION_NAME! : "Westbridge Institute",
        },
      });
      const roleMap = new Map<string, string>();
      for (const name of roles) {
        const r = await t.role.create({
          data: {
            name,
            permissions: {
              connectOrCreate: grants[name].map((name) => ({
                where: { name },
                create: { name },
              })),
            },
          },
        });
        roleMap.set(name, r.id);
      }
      const deps = [
        "Admissions",
        "Hostel",
        "Transportation",
        "Student services",
        "Outreach",
      ].map((name) => ({ ...iid, id: uuid(), name }));
      await t.department.createMany({ data: live ? deps.slice(0, 1) : deps });
      const users = [
        "Aditi Sharma",
        "Karan Shah",
        "Priya Menon",
        "Rohan Iyer",
        "Sneha Kapoor",
        "Arjun Das",
        "Meera Nair",
        "Diya Rao",
        "Kabir Singh",
        "Isha Patel",
      ]
        .slice(0, live ? 1 : 10)
        .map((name, i) => ({
          ...iid,
          id: uuid(),
          name: live ? "Administrator" : name,
          departmentId: deps[i % 3].id,
          email: live
            ? process.env.ADMIN_EMAIL!.toLowerCase()
            : (["admin", "manager", "counsellor", "staff", "owner"][i] ||
                "agent" + i) + "@demo.test",
          hash: password,
        }));
      await t.user.createMany({ data: users });
      await t.userRole.createMany({
        data: users.map((u, i) => ({
          userId: u.id,
          roleId: roleMap.get(
            live ? "SUPER_ADMIN" : i < 5 ? roles[(i + 1) % 5] : "COUNSELLOR",
          )!,
        })),
      });
      if (live) return;
      const names =
          "Ananya Aarav Kavya Vivaan Ishita Rehan Tara Riya Sid Neha Amit Nisha Maya Jai Vihaan Zara Pooja Aditya Dev Sanjana".split(
            " ",
          ),
        last = "Rao Mehta Kapoor Nair Shah Das Verma Kumar Roy Pillai".split(
          " ",
        );
      const contacts = list(200, (i) => ({
        ...iid,
        id: uuid(),
        phone: "+91" + String(i + 1).padStart(10, "0"),
        name: names[i % 20] + " " + last[(i + Math.floor(i / 20)) % 10],
      }));
      await t.contact.createMany({ data: contacts });
      const leads = list(138, (i) => ({
        ...iid,
        id: uuid(),
        contactId: contacts[i].id,
        employeeId: users[i % 10].id,
        course: ["Computer Science", "BBA", "B.Com", "MBA", "B.Sc Physics"][
          rand(5)
        ],
        source: ["Website", "Call", "Walk-in"][i % 3],
        status: stages[rand(8)],
        intent: ["HIGH_INTEREST", "UNKNOWN", "INFORMATION_ONLY"][rand(3)],
        createdAt: stamp(-rand(60000)),
      }));
      await t.lead.createMany({ data: leads });
      const calls = list(840, (i) => {
        const j = i < 10 ? i : rand(200),
          u = users[j % 10],
          status =
            [
              "Answered",
              "Missed",
              "Answered",
              "Answered",
              "Answered",
              "Busy",
              "Failed",
            ][i] ||
            [
              "Missed",
              "Answered",
              "Answered",
              "Answered",
              "Busy",
              "Answered",
              "Failed",
              "Answered",
              "Answered",
              "Answered",
            ][rand(10)],
          incoming = i < 6 ? i % 3 !== 2 : rand(10) < 6,
          duration = status === "Answered" ? 24 + rand(420) : 0,
          startedAt = stamp(
            i < 10
              ? -12 - i * 14
              : -(
                  180 + Math.floor(Math.pow(rand(10000) / 10000, 1.27) * 84000)
                ),
          ),
          recordingStatus = duration
            ? i < 8 || rand(10) > 1
              ? "Available"
              : "Pending"
            : "Unavailable";
        return {
          ...iid,
          id: uuid(),
          provider: "Demo",
          account: "campus",
          externalId: "DEMO-" + (52000 - i),
          contactId: contacts[j].id,
          employeeId: u.id,
          departmentId: u.departmentId,
          leadId: i % 4 === 0 ? null : leads[j]?.id,
          direction: incoming ? "Incoming" : "Outgoing",
          status,
          duration,
          caller: incoming ? contacts[j].phone : "Desk",
          receiver: incoming ? "Desk" : contacts[j].phone,
          startedAt,
          endedAt: new Date(+startedAt + duration * 1000),
          recordingStatus,
          transcriptionStatus:
            recordingStatus === "Available" && i % 3 !== 2
              ? "COMPLETED"
              : "PENDING",
          createdAt: startedAt,
        };
      });
      await t.call.createMany({ data: calls });
      await t.recording.createMany({
        data: calls
          .filter((c) => c.duration)
          .map((c) => ({
            ...iid,
            callId: c.id,
            status: c.recordingStatus,
            mime: "audio/wav",
            storage: "Demo",
            size: 670700,
            duration: 15,
          })),
      });
      const transcripts = calls
        .filter((c) => c.transcriptionStatus === "COMPLETED")
        .map((c, i) => ({
          ...iid,
          id: uuid(),
          callId: c.id,
          version: 1,
          provider: "Demo",
          model: "Fixture v1",
          text: i % 4 === 3 ? hindi : sample,
          language: i % 4 === 3 ? "hi-IN" : "en-IN",
          status: "COMPLETED",
          processedAt: new Date(+c.endedAt + 6000),
          createdAt: c.endedAt,
        }));
      await t.transcript.createMany({ data: transcripts });
      await t.callInsight.createMany({
        data: transcripts.map((c) => ({
          ...iid,
          callId: c.callId,
          transcriptId: c.id,
          summary: details.shortSummary,
          details,
          model: "Fixture v1",
          promptVersion: "1",
          createdAt: c.processedAt!,
        })),
      });
      await t.followUp.createMany({
        data: list(42, (i) => ({
          ...iid,
          contactId: contacts[i].id,
          employeeId: users[i % 10].id,
          leadId: leads[i].id,
          title: [
            "Discuss eligibility",
            "Share fee structure",
            "Application check-in",
            "Campus visit",
          ][i % 4],
          due: stamp(i < 6 ? 20 + i * 55 : i < 14 ? -i * 80 : i * 170),
          priority: ["High", "Normal", "Low"][i % 3],
          status: i >= 10 && i < 14 ? "Completed" : "Pending",
          completedAt: i >= 10 && i < 14 ? stamp(-10) : null,
          createdAt: stamp(-1500),
        })),
      });
      await t.backgroundJob.create({
        data: {
          ...iid,
          userId: users[0].id,
          kind: "Sync",
          resource: institutionId,
          status: "FAILED",
          payload: {},
          attempts: 3,
          error: "Simulated timeout",
          createdAt: stamp(-90),
        },
      });
      await t.integrationConfiguration.create({
        data: {
          ...iid,
          provider: "Demo",
          lastFailure: stamp(-90),
          lastSuccess: stamp(-5),
        },
      });
      await t.notification.createMany({
        data: users.map((u) => ({
          ...iid,
          userId: u.id,
          title: "Review pending callbacks",
          href: "/follow-ups",
        })),
      });
    },
    { timeout: 60000 },
  );
}
main()
  .catch(() => {
    console.error(
      "Initialization failed. Check environment, migrations and empty database.",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
