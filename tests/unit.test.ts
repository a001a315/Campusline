import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  duration,
  delta,
  rate,
  later,
  isBusy,
  grants,
  dates,
} from "../src/lib/core";
import { chunks } from "../src/lib/integrations/sarvam";
import { mockInsight, insight, sample } from "../src/lib/integrations/insights";
import { mapStatus } from "../src/lib/integrations/telephony";
import { safe } from "../src/lib/exports";
test("Indian phone formats collapse to one key", () => {
  assert.equal(normalize("09876543210"), normalize("+91 98765-43210"));
  assert.throws(() => normalize("invalid"));
});
test("roles restrict downloads", () => {
  assert(!grants.STAFF.includes("transcripts.read"));
  assert(!grants.COUNSELLOR.includes("recordings.download"));
  assert(grants.MANAGER.includes("recordings.download"));
});
test("only documented mock statuses are accepted", () => {
  assert.equal(mapStatus("Busy"), "Busy");
  assert.throws(() => mapStatus("unknown"));
});
test("rates and durations", () => {
  assert.equal(duration(129), "2:09");
  assert.equal(rate(5, 0), null);
  assert.equal(rate(1, 3), 33.3);
  assert.equal(delta(8, 4), 100);
  assert.equal(
    +dates({ range: "Today" }).lt - +dates({ range: "Today" }).gte,
    86400000,
  );
});
test("backoff has jitter and queued states suppress duplicate requests", () => {
  assert(+later(3) > Date.now() + 15000);
  assert(isBusy("RETRYING"));
  assert(!isBusy("FAILED"));
});
test("structured insights reject incomplete values", async () => {
  assert.throws(() => insight.parse({ shortSummary: "admit" }));
  assert.equal(
    insight.parse(await mockInsight.generate(sample)).interestedCourse,
    null,
  );
});
test("CSV formula neutralization", () => assert.equal(safe(" =1+2"), "' =1+2"));
test("strict WAV boundaries", () => {
  assert.throws(() => chunks(Buffer.alloc(1024)));
  const wav = Buffer.alloc(44 + 16000 * 61);
  wav.write("RIFF");
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  assert.deepEqual(
    chunks(wav).map((v) => v.length - 44),
    [464000, 464000, 48000],
  );
});
