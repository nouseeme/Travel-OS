"use client";
import { useState, useEffect, useCallback } from "react";
import { Bell, Mail, Plug, Unplug } from "lucide-react";
import type { Person } from "@/lib/model";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  type EmailNotificationPreferences,
} from "@/lib/notification-prefs";
import { Modal } from "./ui/dialog";
import { Button } from "./ui/button";
import { initials } from "@/lib/format";

interface OAuthConnection {
  id: string;
  client_id: string;
  client_name: string;
  scope: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "Belum pernah dipakai";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function PersonalSettingsModal({
  open,
  onClose,
  user,
  preferences,
  busy,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  user: Person;
  preferences?: EmailNotificationPreferences;
  busy: boolean;
  onSave: (prefs: EmailNotificationPreferences) => Promise<void>;
}) {
  const [draft, setDraft] = useState<EmailNotificationPreferences>(() =>
    normalizeNotificationPreferences(
      preferences || DEFAULT_NOTIFICATION_PREFERENCES,
    ),
  );
  const [connections, setConnections] = useState<OAuthConnection[]>([]);
  const [loadingConnections, setLoadingConnections] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [connError, setConnError] = useState("");

  const loadConnections = useCallback(async () => {
    setLoadingConnections(true);
    setConnError("");
    try {
      const res = await fetch("/api/oauth/connections", {
        cache: "no-store",
      });
      if (!res.ok) {
        setConnections([]);
        return;
      }
      const json = (await res.json()) as { connections?: OAuthConnection[] };
      setConnections(Array.isArray(json.connections) ? json.connections : []);
    } catch {
      setConnError("Gagal memuat daftar aplikasi AI terhubung.");
    } finally {
      setLoadingConnections(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setDraft(
        normalizeNotificationPreferences(
          preferences || DEFAULT_NOTIFICATION_PREFERENCES,
        ),
      );
      void loadConnections();
    }
  }, [open, preferences, loadConnections]);

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    setConnError("");
    try {
      const res = await fetch("/api/oauth/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        setConnError("Gagal memutuskan akses aplikasi AI.");
        return;
      }
      setConnections((prev) => prev.filter((c) => c.id !== id));
    } catch {
      setConnError("Gagal memutuskan akses aplikasi AI.");
    } finally {
      setRevokingId(null);
    }
  };

  const toggle = (key: keyof EmailNotificationPreferences) => {
    setDraft((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(draft);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Personal Settings"
      description="Atur preferensi notifikasi email dan koneksi aplikasi AI untuk akun Anda."
    >
      <div className="pref-modal">
        <div className="pref-profile">
          <span className="avatar">{initials(user.name || "User")}</span>
          <div>
            <b>{user.name}</b>
            <small>
              <Mail size={12} />
              {user.email}
            </small>
          </div>
          <span className="tag neutral">{user.role}</span>
        </div>

        <form className="pref-form" onSubmit={handleSubmit}>
          <div className="pref-section">
            <div className="pref-section-head">
              <Bell size={14} />
              <span>Notifikasi Email</span>
            </div>

            <div className="pref-list">
              <label className="pref-row">
                <div>
                  <b>Penugasan Task</b>
                  <small>
                    Kirim email saat Anda ditugaskan atau tugas dipindahkan oleh
                    anggota tim lain.
                  </small>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  className="pref-switch"
                  checked={draft.task}
                  disabled={busy}
                  onChange={() => toggle("task")}
                />
              </label>

              <label className="pref-row">
                <div>
                  <b>Lead &amp; Trip</b>
                  <small>
                    Kirim email saat Anda ditunjuk sebagai PIC atau ditambahkan
                    ke tim Lead/Trip.
                  </small>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  className="pref-switch"
                  checked={draft.journey}
                  disabled={busy}
                  onChange={() => toggle("journey")}
                />
              </label>

              {user.role === "admin" && (
                <label className="pref-row">
                  <div>
                    <b>Pengajuan Koreksi Finance</b>
                    <small>
                      Kirim email saat ada pengajuan koreksi transaksi yang
                      menunggu persetujuan admin.
                    </small>
                  </div>
                  <input
                    type="checkbox"
                    role="switch"
                    className="pref-switch"
                    checked={draft.finance}
                    disabled={busy}
                    onChange={() => toggle("finance")}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="pref-actions">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={busy}
            >
              Batal
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Menyimpan..." : "Simpan preferensi"}
            </Button>
          </div>
        </form>

        <section className="pref-section pref-section-divided">
          <div className="pref-section-head">
            <Plug size={14} />
            <span>Connected AI Apps (MCP)</span>
          </div>

          {connError && <div className="notice">{connError}</div>}

          <div className="pref-list">
            {loadingConnections ? (
              <div className="pref-empty">
                Memuat aplikasi AI yang terhubung...
              </div>
            ) : connections.length === 0 ? (
              <div className="pref-empty">
                Belum ada aplikasi AI (Claude, ChatGPT, Cursor, dll.) yang
                terhubung ke akun Anda.
              </div>
            ) : (
              connections.map((conn) => (
                <div className="pref-row pref-row-static" key={conn.id}>
                  <div>
                    <b>{conn.client_name}</b>
                    <small className="pref-conn-meta">
                      Terhubung: {formatShortDate(conn.created_at)} · Terakhir
                      dipakai: {formatShortDate(conn.last_used_at)}
                    </small>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={revokingId === conn.id}
                    onClick={() => void handleRevoke(conn.id)}
                  >
                    <Unplug size={13} />
                    {revokingId === conn.id ? "Memutus..." : "Putuskan Akses"}
                  </Button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}
