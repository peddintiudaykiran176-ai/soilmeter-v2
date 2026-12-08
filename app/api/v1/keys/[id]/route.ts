import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/index";
import { apiKeys } from "@/db/schema";
import { getAuth } from "@/lib/auth";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Authentication required" }, 401);

    const { id } = await context.params;
    const [revoked] = await db.update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(
        eq(apiKeys.id, id),
        eq(apiKeys.userId, session.user.id),
        isNull(apiKeys.revokedAt),
      ))
      .returning({ id: apiKeys.id });

    if (!revoked) return json({ error: "API key not found or already revoked" }, 404);
    return json({ success: true, message: "API key revoked" });
  } catch (error) {
    console.error("API KEY REVOKE ERROR:", error);
    return json({ error: "Unable to revoke API key" }, 500);
  }
}
