import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const AUTH_CODE_TTL_SECONDS = 300; // 5 minutes

export interface McpAuthContext {
  tokenId: string;
  userId: string;
  clientId: string;
  clientName: string;
  scope: string;
  resource: string | null;
}

export interface OAuthClientRecord {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
  created_at: string;
}

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export function generateOpaqueToken(prefix: string, bytes = 32): string {
  return `${prefix}_${randomBytes(bytes).toString("base64url")}`;
}

export function verifyPkceS256(
  codeVerifier: string,
  codeChallenge: string,
): boolean {
  if (!codeVerifier || !codeChallenge) return false;
  if (codeVerifier.length < 43 || codeVerifier.length > 128) return false;
  const computed = createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(codeChallenge, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function oauthIssuer(request: Request): string {
  const configured = process.env.APP_URL?.trim();
  const base = configured || new URL(request.url).origin;
  return base.replace(/\/+$/, "");
}

export const OAUTH_SCOPES_SUPPORTED = ["mcp", "offline_access"] as const;

export function mcpResourceUrl(
  request: Request,
  resourcePath: "/api/mcp" | "/mcp" = "/api/mcp",
): string {
  return `${oauthIssuer(request)}${resourcePath}`;
}

export function mcpProtectedResourceMetadata(
  request: Request,
  resourcePath: "/api/mcp" | "/mcp" = "/api/mcp",
) {
  const issuer = oauthIssuer(request);
  return {
    resource: mcpResourceUrl(request, resourcePath),
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: [...OAUTH_SCOPES_SUPPORTED],
  };
}

export function isAllowedRedirectUri(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.hash) return false;
    if (parsed.protocol === "https:") return true;
    if (parsed.protocol === "http:") {
      return (
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "localhost" ||
        parsed.hostname === "[::1]"
      );
    }
    if (
      /^[a-z][a-z0-9+.-]*:$/.test(parsed.protocol) &&
      !["javascript:", "data:", "vbscript:", "file:", "blob:"].includes(
        parsed.protocol,
      )
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function corsHeaders(methods = "GET, POST, OPTIONS"): HeadersInit {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers":
      "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
    "Cache-Control": "no-store",
  };
}

export function wwwAuthenticateHeader(request: Request, error?: string): string {
  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  const metadataPath =
    pathname === "/mcp"
      ? "/.well-known/oauth-protected-resource/mcp"
      : "/.well-known/oauth-protected-resource";
  const metadataUrl = `${oauthIssuer(request)}${metadataPath}`;
  const parts = [`Bearer resource_metadata="${metadataUrl}"`];
  if (error) parts.push(`error="${error}"`);
  return parts.join(", ");
}
