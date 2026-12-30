import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  authenticateMcpRequest,
  corsHeaders,
  oauthIssuer,
  wwwAuthenticateHeader,
} from "@/lib/mcp/oauth";
import { McpExecutor } from "@/lib/mcp/executor";
import { createSupabaseMcpBackend } from "@/lib/mcp/supabase-backend";
import { createTravelOsMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(
    corsHeaders("GET, POST, DELETE, OPTIONS"),
  )) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function unauthorized(request: Request) {
  const hasAuthHeader = Boolean(request.headers.get("authorization")?.trim());
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Unauthorized. Authenticate via Travel OS OAuth 2.1.",
      },
      id: null,
    },
    {
      status: 401,
      headers: {
        ...corsHeaders("GET, POST, DELETE, OPTIONS"),
        "WWW-Authenticate": wwwAuthenticateHeader(
          request,
          hasAuthHeader ? "invalid_token" : undefined,
        ),
      },
    },
  );
}

async function handleMcpRequest(request: Request): Promise<Response> {
  const auth = await authenticateMcpRequest(request);
  if (!auth) return unauthorized(request);

  const backend = createSupabaseMcpBackend(auth);
  const executor = new McpExecutor(auth, backend, oauthIssuer(request));
  const server = createTravelOsMcpServer(executor);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    return withCors(response);
  } finally {
    await server.close().catch(() => {});
  }
}

export async function POST(request: Request) {
  return handleMcpRequest(request);
}

export async function GET(request: Request) {
  return handleMcpRequest(request);
}

export async function DELETE(request: Request) {
  return handleMcpRequest(request);
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("GET, POST, DELETE, OPTIONS"),
  });
}
