import { randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/index";
import { apiKeys } from "@/db/schema";
import { getAuth } from "@/lib/auth";
import { generateApiKey, hashApiKey } from "@/lib/api-key";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function currentUser(request: Request) {
  const session = await getAuth().api.getSession({ headers: request.headers });
  return session?.user ?? null;
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: "Authentication required" }, 401);
    const rows = await db.select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      expiresAt: apiKeys.expiresAt,
      revokedAt: apiKeys.revokedAt,
    }).from(apiKeys).where(eq(apiKeys.userId, user.id)).orderBy(desc(apiKeys.createdAt));
    return json({ data: rows });
  } catch (error) {
    console.error("API KEY LIST ERROR:", error);
    return json({ error: "Unable to list API keys" }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: "Authentication required" }, 401);

    let body: unknown;
    try { body = await request.json(); } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Invalid request body" }, 400);
    }

    const { name, expires_at } = body as { name?: unknown; expires_at?: unknown };
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100) {
      return json({ error: "name must be 1–100 characters" }, 400);
    }

    let expiresAt: Date | null = null;
    if (expires_at !== undefined && expires_at !== null) {
      if (typeof expires_at !== "string") return json({ error: "expires_at must be an ISO date or null" }, 400);
      expiresAt = new Date(expires_at);
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        return json({ error: "expires_at must be a valid future date" }, 400);
      }
    }

    const plaintextKey = generateApiKey();
    const keyHash = hashApiKey(plaintextKey);
    const [created] = await db.insert(apiKeys).values({
      userId: user.id,
      name: name.trim(),
      keyPrefix: plaintextKey.slice(0, 18),
      keyHash,
      expiresAt,
    }).returning({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      createdAt: apiKeys.createdAt,
      expiresAt: apiKeys.expiresAt,
    });

    // The plaintext key is returned once and is never stored.
    return json({
      success: true,
      message: "Copy this key now. It cannot be displayed again.",
      key: plaintextKey,
      data: created,
      permissions: ["telemetry:read", "telemetry:create", "telemetry:update", "telemetry:delete"],
      device_access: "all devices owned by the API key owner",
    }, 201);
  } catch (error) {
    console.error("API KEY CREATE ERROR:", error);
    return json({ error: "Unable to create API key" }, 500);
  }
}
