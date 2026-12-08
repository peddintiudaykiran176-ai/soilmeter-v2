import { and, count, desc, eq, gte, lt, lte, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/index";
import { devices, soilTelemetry } from "@/db/schema";
import { apiError, authenticateApiKey } from "@/lib/api-key";

const MAX_PAGE_SIZE = 500;
const MAX_MESSAGE_LENGTH = 2000;

function parseIntParam(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n <= max ? n : null;
}
function validMoisture(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}
function serialize(row: typeof soilTelemetry.$inferSelect) {
  return { ...row, id: row.id.toString(), createdAt: row.createdAt?.toISOString() ?? null };
}
function deviceScope(userId: string) {
  return db.select({ deviceId: devices.deviceId }).from(devices).where(eq(devices.userId, userId));
}

export async function GET(request: Request) {
  try {
    const auth = await authenticateApiKey(request);
    if (!auth) return apiError("A valid API key is required", 401);
    const url = new URL(request.url);
    const deviceId = url.searchParams.get("device_id")?.trim() || null;
    const page = parseIntParam(url.searchParams.get("page"), 1, 10000);
    const pageSize = parseIntParam(url.searchParams.get("page_size"), 50, MAX_PAGE_SIZE);
    const startAtRaw = url.searchParams.get("start_at");
    const endAtRaw = url.searchParams.get("end_at");
    const startAt = startAtRaw ? new Date(startAtRaw) : null;
    const endAt = endAtRaw ? new Date(endAtRaw) : null;

    if (page === null || pageSize === null ||
      (url.searchParams.has("device_id") && (!deviceId || deviceId.length > 128)) ||
      (startAtRaw && (!Number.isFinite(startAt!.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(startAtRaw))) ||
      (endAtRaw && (!Number.isFinite(endAt!.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(endAtRaw))) ||
      (startAt && endAt && startAt > endAt)) {
      return apiError("Invalid filters. Check device_id, ISO timestamps, page and page_size.", 400);
    }

    const conditions: SQL[] = [eq(soilTelemetry.deviceId, soilTelemetry.deviceId)];
    // Account-wide scope: telemetry is visible only for devices owned by the API-key owner.
    conditions.push((await import("drizzle-orm")).inArray(soilTelemetry.deviceId, deviceScope(auth.userId)));
    if (deviceId) conditions.push(eq(soilTelemetry.deviceId, deviceId));
    if (startAt) conditions.push(gte(soilTelemetry.createdAt, startAt));
    if (endAt) conditions.push(lte(soilTelemetry.createdAt, endAt));
    const where = and(...conditions);
    const offset = (page - 1) * pageSize;
    const [rows, [total]] = await Promise.all([
      db.select().from(soilTelemetry).where(where)
        .orderBy(desc(soilTelemetry.createdAt), desc(soilTelemetry.id))
        .limit(pageSize).offset(offset),
      db.select({ total: count() }).from(soilTelemetry).where(where),
    ]);
    return NextResponse.json({
      data: rows.map(serialize),
      pagination: { page, pageSize, total: total.total, totalPages: Math.ceil(total.total / pageSize) },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("EXTERNAL TELEMETRY GET ERROR:", error);
    return apiError("Unable to fetch telemetry", 500);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateApiKey(request);
    if (!auth) return apiError("A valid API key is required", 401);
    let body: unknown;
    try { body = await request.json(); } catch { return apiError("Invalid JSON body", 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return apiError("Invalid request body", 400);
    const { device_id, message, moisture = null } = body as {
      device_id?: unknown; message?: unknown; moisture?: unknown;
    };
    if (typeof device_id !== "string" || !device_id.trim() || device_id.trim().length > 128 ||
      typeof message !== "string" || !message.trim() || message.length > MAX_MESSAGE_LENGTH ||
      (moisture !== null && !validMoisture(moisture))) {
      return apiError("device_id, message or moisture is invalid", 400);
    }
    const [owned] = await db.select({ deviceId: devices.deviceId }).from(devices)
      .where(and(eq(devices.userId, auth.userId), eq(devices.deviceId, device_id.trim()))).limit(1);
    if (!owned) return apiError("Device not found in this API key owner's account", 403);

    const [row] = await db.insert(soilTelemetry).values({
      deviceId: device_id.trim(), message: message.trim(), moisture,
    }).returning();
    return NextResponse.json({ success: true, data: serialize(row) }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("EXTERNAL TELEMETRY POST ERROR:", error);
    return apiError("Unable to save telemetry", 500);
  }
}
