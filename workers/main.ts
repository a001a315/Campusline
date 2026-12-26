import "dotenv/config";
import { config, db } from "../src/lib/db";
import { claim, maintain, run } from "../src/lib/jobs";
import { setTimeout as sleep } from "node:timers/promises";
let stop = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stop = true;
  });
async function loop() {
  while (!stop) {
    try {
      const job = await claim();
      if (job) await run(job);
      else await sleep(1000);
    } catch {
      console.error('{"error":"worker cycle failed"}');
      await sleep(5000);
    }
  }
}
async function tick() {
  let next = 0;
  while (!stop) {
    try {
      await db.heartbeat.upsert({
        where: { name: "worker" },
        create: { name: "worker" },
        update: { updatedAt: new Date() },
      });
      if (Date.now() > next) {
        next = Date.now() + 60000;
        await maintain();
      }
    } catch {
      console.error('{"error":"maintenance failed"}');
    }
    await sleep(10000);
  }
}
Promise.all([
  tick(),
  ...Array.from({ length: config().JOB_CONCURRENCY }, loop),
]).finally(() => db.$disconnect());
