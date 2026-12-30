"use client";
import { useState, useEffect } from "react";
import { Bell, Mail } from "lucide-react";
import type { Person } from "@/lib/model";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  type EmailNotificationPreferences,
} from "@/lib/notification-prefs";
import { Modal } from "./ui/dialog";
import { Button } from "./ui/button";
import { initials } from "@/lib/format";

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

  useEffect(() => {
    if (open) {
      setDraft(
        normalizeNotificationPreferences(
          preferences || DEFAULT_NOTIFICATION_PREFERENCES,
        ),
      );
    }
  }, [open, preferences]);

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
      description="Atur preferensi notifikasi email yang dikirim ke akun Anda."
    >
      <form className="form-grid" onSubmit={handleSubmit}>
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
              checked={draft.task}
              disabled={busy}
              onChange={() => toggle("task")}
            />
          </label>

          <label className="pref-row">
            <div>
              <b>Lead &amp; Trip</b>
              <small>
                Kirim email saat Anda ditunjuk sebagai PIC atau ditambahkan ke
                tim Lead/Trip.
              </small>
            </div>
            <input
              type="checkbox"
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
                  Kirim email saat ada pengajuan koreksi transaksi yang menunggu
                  persetujuan admin.
                </small>
              </div>
              <input
                type="checkbox"
                checked={draft.finance}
                disabled={busy}
                onChange={() => toggle("finance")}
              />
            </label>
          )}
        </div>

        <div className="form-actions">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Menyimpan..." : "Simpan preferensi"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
