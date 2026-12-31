import { isS3Configured, getEnv } from "@/lib/env";
import { checksum } from "@/lib/crypto";

export interface StoredObject {
  key: string;
  backend: "database" | "s3";
  sizeBytes: number;
  checksum: string;
  contentType: string;
}

export function resultKey(jobId: string, attemptId: string): string {
  return `results/${jobId}/${attemptId}.json`;
}

export async function storeResult(
  jobId: string,
  attemptId: string,
  data: Buffer,
  contentType = "application/json",
): Promise<StoredObject> {
  const key = resultKey(jobId, attemptId);
  const digest = checksum(data);
  const base: StoredObject = {
    key,
    backend: "database",
    sizeBytes: data.length,
    checksum: digest,
    contentType,
  };

  if (!isS3Configured()) return base;

  const env = getEnv();
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID as string,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY as string,
    },
  });
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: data,
        ContentType: contentType,
        Metadata: { checksum: digest, job: jobId },
      }),
    );
  } finally {
    client.destroy();
  }
  return { ...base, backend: "s3" };
}

export async function readStoredResult(
  key: string,
  backend: "database" | "s3",
): Promise<{ data: Buffer; contentType: string } | null> {
  if (backend === "database") return null;

  const env = getEnv();
  const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID as string,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY as string,
    },
  });
  try {
    const response = await client.send(
      new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
    );
    if (!response.Body) return null;
    const bytes = await response.Body.transformToByteArray();
    return {
      data: Buffer.from(bytes),
      contentType: response.ContentType ?? "application/octet-stream",
    };
  } catch (error) {
    console.error("[storage] S3 read failed", error instanceof Error ? error.message : error);
    return null;
  } finally {
    client.destroy();
  }
}

export function storageBackend(): "database" | "s3" {
  return isS3Configured() ? "s3" : "database";
}
