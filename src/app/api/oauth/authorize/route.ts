import { NextResponse } from "next/server";
import { z } from "zod";
import { verifiedClient, adminClient, dbError } from "@/lib/supabase/server";
import { body, failure, originCheck } from "@/lib/http";
import { AppError } from "@/lib/domain";
import {
  AUTH_CODE_TTL_SECONDS,
  generateOpaqueToken,
  hashToken,
  type OAuthClientRecord,
} from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

const authorizeSchema = z.object({
  decision: z.enum(["approve", "deny"]),
  client_id: z.string().trim().min(1).max(200),
  redirect_uri: z.string().trim().min(1).max(2048),
  code_challenge: z.string().trim().min(43).max(128),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(1024).optional(),
  scope: z.string().max(200).optional(),
  resource: z.string().max(2048).optional(),
});

export async function POST(request: Request) {
  try {
    originCheck(request);
    const input = authorizeSchema.parse(await body(request));
    const client = await verifiedClient();
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) throw new AppError("Silakan login.", 401);

    // Ensure active Travel OS membership
    const snap = await client.rpc("app_snapshot", {
      view_name: "home",
      filters: {},
    });
    if (snap.error) dbError(snap.error);

    const admin = adminClient();
    const clientRes = await admin.rpc("mcp_oauth_get_client", {
      p_client_id: input.client_id,
    });
    if (clientRes.error || !clientRes.data) {
      throw new AppError("OAuth client tidak ditemukan.", 400);
    }
    const oauthClient = clientRes.data as OAuthClientRecord;
    if (!oauthClient.redirect_uris.includes(input.redirect_uri)) {
      throw new AppError("Redirect URI tidak terdaftar untuk client ini.", 400);
    }

    const redirect = new URL(input.redirect_uri);
    if (input.state) redirect.searchParams.set("state", input.state);

    if (input.decision === "deny") {
      redirect.searchParams.set("error", "access_denied");
      redirect.searchParams.set(
        "error_description",
        "Pengguna menolak akses ke Travel OS.",
      );
      return NextResponse.json({ redirect_to: redirect.toString() });
    }

    const rawCode = generateOpaqueToken("tos_code", 32);
    const created = await admin.rpc("mcp_oauth_create_code", {
      p_code_hash: hashToken(rawCode),
      p_client_id: input.client_id,
      p_user_id: user.id,
      p_redirect_uri: input.redirect_uri,
      p_code_challenge: input.code_challenge,
      p_scope: input.scope || "mcp",
      p_resource: input.resource || null,
      p_ttl_seconds: AUTH_CODE_TTL_SECONDS,
    });
    if (created.error) dbError(created.error);

    redirect.searchParams.set("code", rawCode);
    return NextResponse.json({ redirect_to: redirect.toString() });
  } catch (e) {
    return failure(e);
  }
}
