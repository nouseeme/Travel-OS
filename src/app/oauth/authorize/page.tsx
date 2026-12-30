import { supabase, adminClient } from "@/lib/supabase/server";
import type { OAuthClientRecord } from "@/lib/mcp/oauth";
import type { Snapshot } from "@/lib/model";
import { ConsentClient } from "./consent-client";

export const dynamic = "force-dynamic";

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] || "" : v || "";
}

export default async function OAuthAuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const clientId = first(params.client_id);
  const redirectUri = first(params.redirect_uri);
  const responseType = first(params.response_type);
  const codeChallenge = first(params.code_challenge);
  const codeChallengeMethod = first(params.code_challenge_method) || "S256";
  const state = first(params.state);
  const scope = first(params.scope) || "mcp";
  const resource = first(params.resource);

  let errorMessage = "";
  let oauthClient: OAuthClientRecord | null = null;

  if (!clientId || !redirectUri) {
    errorMessage = "Parameter client_id dan redirect_uri wajib disertakan.";
  } else if (responseType !== "code") {
    errorMessage = "Hanya response_type=code yang didukung.";
  } else if (codeChallengeMethod !== "S256" || codeChallenge.length < 43) {
    errorMessage = "PKCE S256 (code_challenge) wajib disertakan.";
  } else {
    try {
      const admin = adminClient();
      const res = await admin.rpc("mcp_oauth_get_client", {
        p_client_id: clientId,
      });
      if (res.error || !res.data) {
        errorMessage = "Aplikasi AI (OAuth client) tidak terdaftar.";
      } else {
        oauthClient = res.data as OAuthClientRecord;
        if (!oauthClient.redirect_uris.includes(redirectUri)) {
          errorMessage = "Redirect URI tidak cocok dengan pendaftaran client.";
          oauthClient = null;
        }
      }
    } catch {
      errorMessage =
        "Konfigurasi server OAuth belum lengkap (SUPABASE_SECRET_KEY).";
    }
  }

  let currentUser: {
    name: string;
    email: string;
    role: string;
    privileges: Record<string, string>;
  } | null = null;

  if (!errorMessage) {
    try {
      const client = await supabase();
      const {
        data: { user },
      } = await client.auth.getUser();
      if (user) {
        const snap = await client.rpc("app_snapshot", {
          view_name: "home",
          filters: {},
        });
        if (!snap.error && snap.data) {
          const s = snap.data as Snapshot;
          currentUser = {
            name: s.user.name,
            email: s.user.email,
            role: s.user.role,
            privileges: s.user.privileges as Record<string, string>,
          };
        }
      }
    } catch {
      currentUser = null;
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-card" style={{ maxWidth: 460 }}>
        <div className="auth-brand">
          <strong>travelOS</strong>
          <span> · Egimu Travel · Remote MCP</span>
        </div>

        {errorMessage || !oauthClient ? (
          <div style={{ marginTop: 16 }}>
            <h1 style={{ fontSize: 20, marginBottom: 8 }}>
              Permintaan Otorisasi Tidak Valid
            </h1>
            <p className="notice" style={{ marginTop: 8 }}>
              {errorMessage || "Client tidak valid."}
            </p>
          </div>
        ) : (
          <ConsentClient
            clientName={oauthClient.client_name}
            oauthParams={{
              client_id: clientId,
              redirect_uri: redirectUri,
              code_challenge: codeChallenge,
              code_challenge_method: "S256",
              state,
              scope,
              resource,
            }}
            user={currentUser}
          />
        )}
      </div>
    </main>
  );
}
