import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/index";
import { apiKeys } from "@/db/schema";

const API_KEY_PREFIX = "sm1_live_";

export function hashApiKey(key: string) {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function generateApiKey() {
  return API_KEY_PREFIX + randomBytes(32).toString("base64url");
}

export async function authenticateApiKey(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer (sm1_live_[A-Za-z0-9_-]{40,})$/.exec(authorization);
  if (!match) return null;

  const keyHash = hashApiKey(match[1]);
  const [record] = await db
    .select({
      id: apiKeys.id,
      userId: apiKeys.userId,
      revokedAt: apiKeys.revokedAt,
      expiresAt: apiKeys.expiresAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, keyHash))
    .limit(1);

  if (!record || record.revokedAt) return null;
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) return null;

  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, record.id));

  return { userId: record.userId, apiKeyId: record.id };
}

export function apiError(message: string, status: number) {
  return Response.json(
    { success: false, error: message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate": status === 401 ? 'Bearer realm="SoilMeter API"' : "",
      },
    },
  );
}
