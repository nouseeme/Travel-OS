import { NextResponse } from "next/server";
import { z } from "zod";
import { adminClient } from "@/lib/supabase/server";
import {
  corsHeaders,
  generateOpaqueToken,
  isAllowedRedirectUri,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

const registerSchema = z.object({
  client_name: z.string().trim().min(1).max(120).default("MCP Client"),
  redirect_uris: z.array(z.string().trim().min(1).max(2048)).min(1).max(10),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
});

export async function POST(request: Request) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "invalid_client_metadata",
          error_description: "client_name dan redirect_uris wajib diisi.",
        },
        { status: 400, headers: corsHeaders("POST, OPTIONS") },
      );
    }

    const invalidUri = parsed.data.redirect_uris.find(
      (u) => !isAllowedRedirectUri(u),
    );
    if (invalidUri) {
      return NextResponse.json(
        {
          error: "invalid_redirect_uri",
          error_description: `Redirect URI tidak diizinkan: ${invalidUri}`,
        },
        { status: 400, headers: corsHeaders("POST, OPTIONS") },
      );
    }

    const clientId = generateOpaqueToken("tos_client", 18);
    const admin = adminClient();
    const { data, error } = await admin.rpc("mcp_oauth_register_client", {
      p_client_id: clientId,
      p_client_name: parsed.data.client_name,
      p_redirect_uris: parsed.data.redirect_uris,
    });
    if (error || !data) {
      return NextResponse.json(
        {
          error: "server_error",
          error_description: "Gagal mendaftarkan OAuth client.",
        },
        { status: 500, headers: corsHeaders("POST, OPTIONS") },
      );
    }

    return NextResponse.json(
      {
        client_id: clientId,
        client_name: parsed.data.client_name,
        redirect_uris: parsed.data.redirect_uris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      { status: 201, headers: corsHeaders("POST, OPTIONS") },
    );
  } catch {
    return NextResponse.json(
      { error: "server_error", error_description: "Permintaan gagal." },
      { status: 500, headers: corsHeaders("POST, OPTIONS") },
    );
  }
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("POST, OPTIONS"),
  });
}
