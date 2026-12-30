import { NextResponse } from "next/server";
import { corsHeaders } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { error: "not_found" },
    { status: 404, headers: corsHeaders("GET, OPTIONS") },
  );
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("GET, OPTIONS"),
  });
}
