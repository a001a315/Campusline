import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { check } from "../../core";
import type { Recording } from "@prisma/client";
function bucket(r: Recording) {
  const Bucket = process.env.S3_BUCKET,
    endpoint = process.env.S3_ENDPOINT;
  check(
    Bucket && (!endpoint || endpoint.startsWith("https://")),
    "Storage unavailable",
    422,
  );
  return {
    client: new S3Client({ endpoint, forcePathStyle: !!endpoint }),
    params: { Bucket, Key: r.institutionId + "/" + r.id + ".wav" },
  };
}
export async function get(r: Recording) {
  const { client, params } = bucket(r);
  const result = await client.send(new GetObjectCommand(params), {
    abortSignal: AbortSignal.timeout(30000),
  });
  check(
    result.Body && result.ContentLength && result.ContentLength <= 57600044,
    "Recording unavailable or too large",
    415,
  );
  return Buffer.from(await result.Body.transformToByteArray());
}
export async function remove(r: Recording) {
  const { client, params } = bucket(r);
  check(
    r.storage === "S3" && params.Key === r.objectKey,
    "Object mapping mismatch",
    409,
  );
  await client.send(new DeleteObjectCommand(params), {
    abortSignal: AbortSignal.timeout(30000),
  });
}
export async function retain(r: Recording, Body: Buffer) {
  const { client, params } = bucket(r);
  await client.send(
    new PutObjectCommand({
      ...params,
      Body,
      ServerSideEncryption: "AES256",
      ContentType: r.mime,
    }),
  );
  return params.Key;
}
