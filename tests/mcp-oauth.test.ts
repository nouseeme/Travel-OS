import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  OAUTH_SCOPES_SUPPORTED,
  generateOpaqueToken,
  hashToken,
  isAllowedRedirectUri,
  mcpProtectedResourceMetadata,
  verifyPkceS256,
  wwwAuthenticateHeader,
} from "../src/lib/mcp/oauth-utils";

test("PKCE S256 verification succeeds for valid verifier and fails for mismatch", () => {
  const verifier = "a".repeat(64);
  const challenge = createHash("sha256")
    .update(verifier, "ascii")
    .digest("base64url");

  assert.equal(verifyPkceS256(verifier, challenge), true);
  assert.equal(verifyPkceS256("b".repeat(64), challenge), false);
  assert.equal(verifyPkceS256("short", challenge), false);
});

test("Opaque token generator and SHA-256 hash work deterministically", () => {
  const t1 = generateOpaqueToken("tos_at", 24);
  const t2 = generateOpaqueToken("tos_at", 24);
  assert.ok(t1.startsWith("tos_at_"));
  assert.notEqual(t1, t2);
  assert.equal(hashToken(t1).length, 64);
  assert.equal(hashToken(t1), hashToken(t1));
});

test("Redirect URI validator allows HTTPS, localhost, and native app schemes; blocks unsafe schemes", () => {
  assert.equal(
    isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback"),
    true,
  );
  assert.equal(
    isAllowedRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect"),
    true,
  );
  assert.equal(isAllowedRedirectUri("http://127.0.0.1:8765/callback"), true);
  assert.equal(isAllowedRedirectUri("http://localhost:3333/cb"), true);
  assert.equal(isAllowedRedirectUri("cursor://anysphere.cursor-mcp/oauth"), true);

  assert.equal(isAllowedRedirectUri("http://evil.example.com/cb"), false);
  assert.equal(isAllowedRedirectUri("javascript:alert(1)"), false);
  assert.equal(isAllowedRedirectUri("data:text/html,hi"), false);
  assert.equal(
    isAllowedRedirectUri("https://claude.ai/cb#fragment-disallowed"),
    false,
  );
});

test("OAuth protected-resource metadata advertises offline_access and matches /api/mcp and /mcp", () => {
  assert.deepEqual([...OAUTH_SCOPES_SUPPORTED], ["mcp", "offline_access"]);

  const apiReq = new Request("https://internal.egimu.com/api/mcp");
  const apiMeta = mcpProtectedResourceMetadata(apiReq, "/api/mcp");
  assert.equal(apiMeta.resource, "https://internal.egimu.com/api/mcp");
  assert.deepEqual(apiMeta.scopes_supported, ["mcp", "offline_access"]);
  assert.equal(
    wwwAuthenticateHeader(apiReq),
    'Bearer resource_metadata="https://internal.egimu.com/.well-known/oauth-protected-resource"',
  );
  assert.equal(
    wwwAuthenticateHeader(apiReq, "invalid_token"),
    'Bearer resource_metadata="https://internal.egimu.com/.well-known/oauth-protected-resource", error="invalid_token"',
  );

  const aliasReq = new Request("https://internal.egimu.com/mcp");
  const aliasMeta = mcpProtectedResourceMetadata(aliasReq, "/mcp");
  assert.equal(aliasMeta.resource, "https://internal.egimu.com/mcp");
  assert.deepEqual(aliasMeta.scopes_supported, ["mcp", "offline_access"]);
  assert.equal(
    wwwAuthenticateHeader(aliasReq),
    'Bearer resource_metadata="https://internal.egimu.com/.well-known/oauth-protected-resource/mcp"',
  );
});
