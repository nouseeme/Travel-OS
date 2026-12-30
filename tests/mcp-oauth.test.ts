import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  generateOpaqueToken,
  hashToken,
  isAllowedRedirectUri,
  verifyPkceS256,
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
