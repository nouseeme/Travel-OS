"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Lock, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ConsentClientProps {
  clientName: string;
  oauthParams: {
    client_id: string;
    redirect_uri: string;
    code_challenge: string;
    code_challenge_method: "S256";
    state: string;
    scope: string;
    resource: string;
  };
  user: {
    name: string;
    email: string;
    role: string;
    privileges: Record<string, string>;
  } | null;
}

export function ConsentClient({
  clientName,
  oauthParams,
  user,
}: ConsentClientProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", email, password }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error || "Login gagal.");
        setBusy(false);
        return;
      }
      router.refresh();
      setBusy(false);
    } catch {
      setError("Koneksi gagal. Coba lagi.");
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    setError("");
    try {
      await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (decision: "approve" | "deny") => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          ...oauthParams,
        }),
      });
      const json = (await res.json()) as {
        redirect_to?: string;
        error?: string;
      };
      if (!res.ok || !json.redirect_to) {
        setError(json.error || "Gagal memproses otorisasi.");
        setBusy(false);
        return;
      }
      window.location.href = json.redirect_to;
    } catch {
      setError("Koneksi gagal. Coba lagi.");
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div style={{ marginTop: 16 }}>
        <h1 style={{ fontSize: 20, marginBottom: 6 }}>
          Masuk ke Travel OS untuk menghubungkan {clientName}
        </h1>
        <p style={{ fontSize: 13, opacity: 0.78, marginBottom: 16 }}>
          Gunakan akun Travel OS pribadi Anda. Akses AI akan mengikuti role dan
          privilege akun Anda.
        </p>

        {error && (
          <div className="notice" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        <form className="modal-form" onSubmit={handleLogin}>
          <label>
            Email *
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              disabled={busy}
            />
          </label>
          <label>
            Password *
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              disabled={busy}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busy}>
              {busy ? "Memeriksa..." : "Masuk & Lanjutkan"}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ShieldCheck size={20} />
        <h1 style={{ fontSize: 20, margin: 0 }}>
          Izinkan {clientName} mengakses Travel OS?
        </h1>
      </div>

      <p style={{ fontSize: 13, opacity: 0.78, marginTop: 8 }}>
        Aplikasi AI ini meminta akses ke akun Travel OS Anda. Semua aksi akan
        mengikuti hak akses Anda dan tercatat di Audit Log dengan penanda{" "}
        <code>MCP</code>.
      </p>

      <div
        className="pref-profile"
        style={{
          marginTop: 14,
          marginBottom: 14,
          justifyContent: "space-between",
        }}
      >
        <div>
          <b>{user.name}</b>
          <small style={{ display: "block" }}>{user.email}</small>
        </div>
        <span className="tag neutral">{user.role}</span>
      </div>

      <div
        className="notice"
        style={{ fontSize: 12, lineHeight: 1.5, marginBottom: 14 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Lock size={13} />
          <b>Batasan keamanan otomatis:</b>
        </div>
        <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
          <li>
            Aksi hapus/void permanen (void transaksi, hapus dokumen/kontak,
            deactivate akun) tetap dikunci hanya lewat Web UI.
          </li>
          <li>
            Anda dapat memutuskan akses kapan saja dari{" "}
            <b>Personal Settings &rarr; Connected AI Apps</b>.
          </li>
        </ul>
      </div>

      {error && (
        <div className="notice" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      <div
        className="form-actions"
        style={{ justifyContent: "space-between", alignItems: "center" }}
      >
        <Button
          type="button"
          variant="ghost"
          onClick={handleSwitchAccount}
          disabled={busy}
        >
          <LogOut size={14} /> Ganti Akun
        </Button>
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            type="button"
            variant="ghost"
            onClick={() => handleDecision("deny")}
            disabled={busy}
          >
            Tolak
          </Button>
          <Button
            type="button"
            onClick={() => handleDecision("approve")}
            disabled={busy}
          >
            {busy ? "Memproses..." : "Izinkan Akses"}
          </Button>
        </div>
      </div>
    </div>
  );
}
