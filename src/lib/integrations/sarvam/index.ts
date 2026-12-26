import { z } from "zod";
import { check, Problem } from "../../core";
import { sample, hindi } from "../insights";
export const model = "saaras:v4";
export function chunks(audio: Buffer) {
  const invalid =
    "Use canonical mono 16-bit PCM WAV at 8 or 16 kHz, up to 30 minutes";
  check(
    audio.length >= 46 &&
      audio.length <= 57600044 &&
      audio.toString("ascii", 0, 4) === "RIFF" &&
      audio.toString("ascii", 8, 16) === "WAVEfmt " &&
      audio.readUInt32LE(16) === 16 &&
      audio.readUInt16LE(20) === 1 &&
      audio.readUInt16LE(22) === 1 &&
      audio.readUInt16LE(34) === 16 &&
      audio.toString("ascii", 36, 40) === "data",
    invalid,
    415,
  );
  const hz = audio.readUInt32LE(24),
    size = hz * 2 * 29;
  check(
    [8000, 16000].includes(hz) &&
      audio.length % 2 === 0 &&
      audio.length - 44 <= hz * 3600 &&
      audio.readUInt32LE(40) === audio.length - 44 &&
      audio.readUInt32LE(28) === hz * 2 &&
      audio.readUInt16LE(32) === 2,
    invalid,
    415,
  );
  const parts: Buffer[] = [];
  for (let i = 44; i < audio.length; i += size) {
    const b = Buffer.concat([
      audio.subarray(0, 44),
      audio.subarray(i, i + size),
    ]);
    b.writeUInt32LE(b.length - 8, 4);
    b.writeUInt32LE(b.length - 44, 40);
    parts.push(b);
  }
  return parts;
}
const result = z.object({
  request_id: z.string().nullish(),
  language_code: z.string().nullish(),
  transcript: z.string(),
});
export async function transcribe(
  audio: Buffer,
  language: string,
  mock: boolean,
) {
  if (mock)
    return {
      text: language === "hi-IN" ? hindi : sample,
      language: language === "hi-IN" ? "hi-IN" : "en-IN",
      metadata: { fixture: true },
    };
  const key = process.env.SARVAM_API_KEY;
  check(key, "Sarvam key missing", 422);
  const results = [];
  for (const b of chunks(audio)) {
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(b)], { type: "audio/wav" }),
      "clip.wav",
    );
    form.append("language_code", language);
    form.append("model", model);
    form.append("mode", "transcribe");
    const r = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": key },
      body: form,
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) throw new Problem("Sarvam returned HTTP " + r.status, r.status);
    results.push(result.parse(await r.json()));
  }
  return {
    text: results.map((x) => x.transcript).join("\n"),
    language: results[0].language_code || language,
    metadata: {
      chunks: results.map((x) => ({
        id: x.request_id ?? null,
        language: x.language_code ?? null,
      })),
    },
  };
}
