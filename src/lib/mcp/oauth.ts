import "server-only";
import { adminClient } from "@/lib/supabase/server";
import { hashToken, type McpAuthContext } from "./oauth-utils";

export * from "./oauth-utils";

export async function authenticateMcpRequest(
  request: Request,
): Promise<McpAuthContext | null> {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  const rawToken = match[1];
  if (!rawToken || rawToken.length < 16 || rawToken.length > 512) return null;

  const admin = adminClient();
  const { data, error } = await admin.rpc("mcp_oauth_verify_access", {
    p_access_token_hash: hashToken(rawToken),
  });
  if (error || !data) return null;

  const row = data as {
    token_id: string;
    user_id: string;
    client_id: string;
    client_name: string;
    scope: string;
    resource: string | null;
  };
  return {
    tokenId: row.token_id,
    userId: row.user_id,
    clientId: row.client_id,
    clientName: row.client_name,
    scope: row.scope,
    resource: row.resource,
  };
}
