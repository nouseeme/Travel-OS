import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { flushNotificationOutbox } from "@/lib/notifications";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim() || "";
  if (!secret) return false;
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  const token = header.slice(7).trim();
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handle(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const appUrl = (
      process.env.APP_URL || new URL(request.url).origin
    ).replace(/\/+$/, "");
    const result = await flushNotificationOutbox(appUrl);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error(
      "[cron/notifications] Gagal flush outbox:",
      err instanceof Error ? err.message : String(err),
    );
    return NextResponse.json(
      { error: "Gagal memproses antrean notifikasi." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET(request: Request) {
  return handle(request);
}
