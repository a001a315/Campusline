import { readFile } from "node:fs/promises";
import { z } from "zod";
import { check, Problem } from "../../core";
import { demo, db, Actor } from "../../db";
import type { Recording } from "@prisma/client";
export const mapStatus = (s: string) =>
  z.enum(["Answered", "Missed", "Busy", "Failed"]).parse(s);
export type Incoming = {
  externalId: string;
  phone: string;
  name: string;
  status: string;
  direction: "Incoming" | "Outgoing";
  duration: number;
  startedAt: Date;
  recordingStatus: string;
};
export interface TelephonyProvider {
  name: string;
  account: string;
  test(): Promise<boolean>;
  fetchCalls(
    since: Date,
    cursor?: string,
  ): Promise<{ items: Incoming[]; next?: string }>;
  detail?(id: string): Promise<Incoming>;
  metadata?(id: string): Promise<{ status: string }>;
  audio(id: string): Promise<Buffer>;
  verifyWebhook?(
    body: Buffer,
    headers: Headers,
  ): Promise<{ externalId: string }>;
  employees?(): Promise<string[]>;
  departments?(): Promise<string[]>;
}
const unavailable = async (): Promise<never> => {
  throw new Problem("MyOperator account contract required", 422);
};
const myOperator: TelephonyProvider = {
  name: "MyOperator",
  account: "",
  test: unavailable,
  fetchCalls: unavailable,
  audio: unavailable,
};
export const fixture: TelephonyProvider = {
  name: "Demo",
  account: "campus",
  async test() {
    return true;
  },
  async fetchCalls(since) {
    const startedAt = new Date(Math.floor(Date.now() / 3600000) * 3600000);
    return {
      items:
        startedAt < since
          ? []
          : [
              {
                externalId: "SYNC-" + Number(startedAt),
                phone: "+910000000001",
                name: "Ananya Rao",
                direction: "Incoming",
                duration: 82,
                status: "Answered",
                recordingStatus: "Available",
                startedAt,
              },
            ],
    };
  },
  async audio() {
    return readFile("prisma/fixtures/enquiry.wav");
  },
};
export const provider = demo ? fixture : myOperator;
export async function audio(r: Recording) {
  check(r.status === "Available", "Recording unavailable", 404);
  if (r.storage === "S3") {
    const { get } = await import("../storage");
    return get(r);
  }
  check((r.storage === "Demo") === demo, "Recording source unavailable", 409);
  return provider.audio(r.externalId || r.callId);
}
export async function sync(a: Actor, since: Date) {
  let cursor: string | undefined,
    count = 0;
  do {
    const page = await provider.fetchCalls(since, cursor);
    for (const item of page.items) {
      const institutionId = a.institutionId,
        employee = await db.user.findFirstOrThrow({
          where: { id: a.id, institutionId },
        });
      const contact = await db.contact.upsert({
        where: { institutionId_phone: { institutionId, phone: item.phone } },
        create: { institutionId, phone: item.phone, name: item.name },
        update: {},
      });
      const key = {
          institutionId,
          provider: provider.name,
          account: provider.account,
          externalId: item.externalId,
        },
        fields = {
          status: mapStatus(item.status),
          duration: item.duration,
          recordingStatus: item.recordingStatus,
          endedAt: new Date(+item.startedAt + item.duration * 1000),
        };
      const recording = {
        institutionId,
        storage: provider.name,
        status: item.recordingStatus,
        mime: "audio/wav",
        externalId: item.externalId,
      };
      const existing = await db.call.findUnique({
        where: { institutionId_provider_account_externalId: key },
        select: { recordingStatus: true },
      });
      const saved = await db.call.upsert({
        where: { institutionId_provider_account_externalId: key },
        create: {
          ...key,
          ...fields,
          direction: item.direction,
          startedAt: item.startedAt,
          caller: item.phone,
          receiver: "Desk",
          departmentId: employee.departmentId,
          employeeId: a.id,
          contactId: contact.id,
          recording: { create: recording },
        },
        update: {
          ...fields,
          recording: {
            upsert: {
              create: recording,
              update: { status: item.recordingStatus },
            },
          },
        },
      });
      if (
        (!existing && saved.status === "Missed") ||
        (item.recordingStatus === "Available" &&
          existing?.recordingStatus !== "Available")
      ) {
        const title =
          saved.status === "Missed" ? "New missed call" : "Recording available";
        await db.notification.createMany({
          data: [
            {
              institutionId,
              userId: saved.employeeId,
              title,
              href: "/calls/" + saved.id,
              key: saved.id + title,
            },
          ],
          skipDuplicates: true,
        });
      }
      count++;
    }
    cursor = page.next;
  } while (cursor);
  return count;
}
