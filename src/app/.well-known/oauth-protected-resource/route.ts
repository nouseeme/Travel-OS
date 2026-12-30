import { NextResponse } from "next/server";
import { corsHeaders, mcpProtectedResourceMetadata } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return NextResponse.json(mcpProtectedResourceMetadata(request, "/api/mcp"), {
    headers: corsHeaders("GET, OPTIONS"),
  });
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("GET, OPTIONS"),
  });
}
