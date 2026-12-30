import { NextResponse } from "next/server";
import { corsHeaders, mcpResourceUrl, oauthIssuer } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const issuer = oauthIssuer(request);
  return NextResponse.json(
    {
      resource: mcpResourceUrl(request),
      authorization_servers: [issuer],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp"],
    },
    { headers: corsHeaders("GET, OPTIONS") },
  );
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("GET, OPTIONS"),
  });
}
