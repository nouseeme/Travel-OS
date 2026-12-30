import { NextResponse } from "next/server";
import { corsHeaders, mcpProtectedResourceMetadata } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const joined = `/${path.join("/")}`;

  if (joined === "/api/mcp" || joined === "/mcp") {
    return NextResponse.json(mcpProtectedResourceMetadata(request, joined), {
      headers: corsHeaders("GET, OPTIONS"),
    });
  }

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
