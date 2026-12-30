import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase/server";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  corsHeaders,
  generateOpaqueToken,
  hashToken,
  verifyPkceS256,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

async function parseTokenBody(
  request: Request,
): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(json)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  }
  const text = await request.text();
  const params = new URLSearchParams(text);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

function tokenError(error: string, description: string, status = 400) {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: corsHeaders("POST, OPTIONS") },
  );
}

export async function POST(request: Request) {
  try {
    const body = await parseTokenBody(request);
    const grantType = body.grant_type || "";
    const admin = adminClient();

    if (grantType === "authorization_code") {
      const { code, client_id, redirect_uri, code_verifier } = body;
      if (!code || !client_id || !redirect_uri || !code_verifier) {
        return tokenError(
          "invalid_request",
          "code, client_id, redirect_uri, dan code_verifier wajib diisi.",
        );
      }

      const consumed = await admin.rpc("mcp_oauth_consume_code", {
        p_code_hash: hashToken(code),
        p_client_id: client_id,
        p_redirect_uri: redirect_uri,
      });
      if (consumed.error || !consumed.data) {
        return tokenError(
          "invalid_grant",
          "Authorization code tidak valid atau sudah kadaluarsa.",
        );
      }

      const rec = consumed.data as {
        client_id: string;
        user_id: string;
        code_challenge: string;
        scope: string;
        resource: string | null;
      };

      if (!verifyPkceS256(code_verifier, rec.code_challenge)) {
        return tokenError("invalid_grant", "PKCE code_verifier tidak cocok.");
      }

      const accessToken = generateOpaqueToken("tos_at", 32);
      const refreshToken = generateOpaqueToken("tos_rt", 32);
      const stored = await admin.rpc("mcp_oauth_store_token", {
        p_access_token_hash: hashToken(accessToken),
        p_refresh_token_hash: hashToken(refreshToken),
        p_client_id: rec.client_id,
        p_user_id: rec.user_id,
        p_scope: rec.scope || "mcp",
        p_resource: rec.resource,
        p_access_ttl_seconds: ACCESS_TOKEN_TTL_SECONDS,
        p_refresh_ttl_seconds: REFRESH_TOKEN_TTL_SECONDS,
      });
      if (stored.error) {
        return tokenError(
          "invalid_grant",
          "Membership tidak aktif atau gagal menyimpan token.",
        );
      }

      return NextResponse.json(
        {
          access_token: accessToken,
          token_type: "Bearer",
          expires_in: ACCESS_TOKEN_TTL_SECONDS,
          refresh_token: refreshToken,
          scope: rec.scope || "mcp",
        },
        { headers: corsHeaders("POST, OPTIONS") },
      );
    }

    if (grantType === "refresh_token") {
      const { refresh_token, client_id } = body;
      if (!refresh_token) {
        return tokenError("invalid_request", "refresh_token wajib diisi.");
      }
      const newAccess = generateOpaqueToken("tos_at", 32);
      const newRefresh = generateOpaqueToken("tos_rt", 32);
      const rotated = await admin.rpc("mcp_oauth_rotate_refresh", {
        p_old_refresh_hash: hashToken(refresh_token),
        p_client_id: client_id || "",
        p_new_access_hash: hashToken(newAccess),
        p_new_refresh_hash: hashToken(newRefresh),
        p_access_ttl_seconds: ACCESS_TOKEN_TTL_SECONDS,
        p_refresh_ttl_seconds: REFRESH_TOKEN_TTL_SECONDS,
      });
      if (rotated.error || !rotated.data) {
        return tokenError(
          "invalid_grant",
          "Refresh token tidak valid, sudah dicabut, atau kadaluarsa.",
        );
      }

      const rec = rotated.data as { scope: string };
      return NextResponse.json(
        {
          access_token: newAccess,
          token_type: "Bearer",
          expires_in: ACCESS_TOKEN_TTL_SECONDS,
          refresh_token: newRefresh,
          scope: rec.scope || "mcp",
        },
        { headers: corsHeaders("POST, OPTIONS") },
      );
    }

    return tokenError(
      "unsupported_grant_type",
      "Hanya mendukung authorization_code dan refresh_token.",
    );
  } catch {
    return tokenError("server_error", "Permintaan token gagal.", 500);
  }
}

export function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders("POST, OPTIONS"),
  });
}
