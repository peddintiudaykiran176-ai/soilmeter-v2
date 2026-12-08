import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/index";
import { devices, soilTelemetry } from "@/db/schema";
import { apiError, authenticateApiKey } from "@/lib/api-key";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const validMoisture = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;
const serialize = (row: typeof soilTelemetry.$inferSelect) => ({
  ...row, id: row.id.toString(), createdAt: row.createdAt?.toISOString() ?? null,
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateApiKey(request);
    if (!auth) return apiError("A valid API key is required", 401);
    const { id } = await context.params;
    if (!/^\d{1,20}$/.test(id)) return apiError("Invalid telemetry ID", 400);
    let body: unknown;
    try { body = await request.json(); } catch { return apiError("Invalid JSON body", 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return apiError("Invalid request body", 400);
    const input = body as { message?: unknown; moisture?: unknown };
    const values: { message?: string; moisture?: number | null } = {};
    if (Object.hasOwn(input, "message")) {
      if (typeof input.message !== "string" || !input.message.trim() || input.message.length > 2000) return apiError("message must be 1–2000 characters", 400);
      values.message = input.message.trim();
    }
    if (Object.hasOwn(input, "moisture")) {
      if (input.moisture !== null && !validMoisture(input.moisture)) return apiError("moisture must be between 0 and 100 or null", 400);
      values.moisture = input.moisture as number | null;
    }
    if (!Object.keys(values).length) return apiError("Provide message and/or moisture to update", 400);

    const ownedDevices = db.select({ deviceId: devices.deviceId }).from(devices).where(eq(devices.userId, auth.userId));
    const [row] = await db.update(soilTelemetry).set(values)
      .where(and(eq(soilTelemetry.id, BigInt(id)), inArray(soilTelemetry.deviceId, ownedDevices)))
      .returning();
    if (!row) return apiError("Telemetry record not found", 404);
    return json({ success: true, data: serialize(row) });
  } catch (error) {
    console.error("EXTERNAL TELEMETRY PATCH ERROR:", error);
    return apiError("Unable to update telemetry", 500);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateApiKey(request);
    if (!auth) return apiError("A valid API key is required", 401);
    const { id } = await context.params;
    if (!/^\d{1,20}$/.test(id)) return apiError("Invalid telemetry ID", 400);
    const ownedDevices = db.select({ deviceId: devices.deviceId }).from(devices).where(eq(devices.userId, auth.userId));
    const [row] = await db.delete(soilTelemetry)
      .where(and(eq(soilTelemetry.id, BigInt(id)), inArray(soilTelemetry.deviceId, ownedDevices)))
      .returning({ id: soilTelemetry.id });
    if (!row) return apiError("Telemetry record not found", 404);
    return json({ success: true, deleted_id: row.id.toString() });
  } catch (error) {
    console.error("EXTERNAL TELEMETRY DELETE ERROR:", error);
    return apiError("Unable to delete telemetry", 500);
  }
}
