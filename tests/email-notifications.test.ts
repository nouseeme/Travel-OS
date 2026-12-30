import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  digestEmail,
  financeCorrectionEmail,
  invitationEmail,
  journeyAssignedEmail,
  taskAssignedEmail,
  taskReassignedOutEmail,
} from "../src/lib/email-templates";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
} from "../src/lib/notification-prefs";
import { getSmtpConfig } from "../src/lib/mailer";

describe("email templates", () => {
  it("renders editorial serif/sans HTML with hosted illustration & Egimu logo and escapes user input", () => {
    const mail = taskAssignedEmail({
      appUrl: "https://travelos.egimu.com/",
      recipientName: "Budi <script>",
      actorName: "Noufal",
      taskTitle: "Follow up & konfirmasi",
      due: "2026-12-31",
      contextLabel: "Trip Jepang",
      targetUrl: "https://travelos.egimu.com/trips/123",
    });

    assert.equal(mail.subject, "[travelOS] Tugas baru: Follow up & konfirmasi");
    assert.match(mail.html, /Newsreader/);
    assert.match(
      mail.html,
      /https:\/\/travelos\.egimu\.com\/email\/task\.png/,
    );
    assert.match(
      mail.html,
      /https:\/\/travelos\.egimu\.com\/brand\/egimu-logo\.jpg/,
    );
    assert.match(mail.html, /border-radius:999px/);
    assert.match(mail.html, /Budi &lt;script&gt;/);
    assert.doesNotMatch(mail.html, /<script>/);
    assert.match(mail.text, /Follow up & konfirmasi/);
    assert.match(mail.text, /https:\/\/travelos\.egimu\.com\/trips\/123/);
  });

  it("renders reassignment-out, journey, finance correction, and invitation templates", () => {
    const out = taskReassignedOutEmail({
      appUrl: "https://travelos.egimu.com",
      recipientName: "Siti",
      actorName: "Noufal",
      newAssigneeName: "Raka",
      taskTitle: "Cek visa",
      targetUrl: "https://travelos.egimu.com/home",
    });
    assert.match(out.subject, /Tugas dialihkan: Cek visa/);
    assert.match(out.text, /Raka/);

    const journey = journeyAssignedEmail({
      appUrl: "https://travelos.egimu.com",
      recipientName: "Raka",
      actorName: "Noufal",
      kind: "trip",
      journeyName: "Umroh Februari",
      clientName: "PT Maju",
      roleLabel: "PIC",
      targetUrl: "https://travelos.egimu.com/trips/abc",
    });
    assert.match(journey.subject, /PIC Trip: Umroh Februari/);

    const finance = financeCorrectionEmail({
      appUrl: "https://travelos.egimu.com",
      recipientName: "Admin",
      actorName: "Dina",
      transactionTitle: "DP Hotel",
      amount: "Rp 5.000.000",
      category: "Beban akomodasi",
      reason: "Salah ketik nominal",
      targetUrl: "https://travelos.egimu.com/finance",
    });
    assert.match(finance.subject, /Pengajuan koreksi Finance: DP Hotel/);

    const invite = invitationEmail({
      appUrl: "https://travelos.egimu.com",
      recipientName: "Andi",
      inviterName: "Noufal",
      activationUrl: "https://travelos.egimu.com/auth/callback?token_hash=xyz",
    });
    assert.match(invite.html, /Aktifkan akun/);
    assert.doesNotMatch(invite.html, /Personal Settings/);

    const digest = digestEmail({
      appUrl: "https://travelos.egimu.com",
      recipientName: "Raka",
      allSameCategory: "task",
      items: [
        {
          badge: "Tugas baru",
          title: "Follow up hotel",
          meta: "Ditugaskan oleh Noufal · Deadline 2026-12-31",
          url: "https://travelos.egimu.com/trips/1",
        },
        {
          badge: "Tugas baru",
          title: "Konfirmasi bus",
          meta: "Ditugaskan oleh Noufal",
          url: "https://travelos.egimu.com/trips/1",
        },
      ],
    });
    assert.equal(digest.subject, "[travelOS] 2 pembaruan tugas untuk Anda");
    assert.match(digest.html, /Follow up hotel/);
    assert.match(digest.html, /Konfirmasi bus/);
    assert.match(digest.text, /1\. \[Tugas baru\] Follow up hotel/);
  });
});

describe("notification preferences", () => {
  it("defaults all categories to true and preserves explicit booleans", () => {
    assert.deepEqual(
      normalizeNotificationPreferences(null),
      DEFAULT_NOTIFICATION_PREFERENCES,
    );
    assert.deepEqual(
      normalizeNotificationPreferences({ task: false, finance: false }),
      { task: false, journey: true, finance: false },
    );
  });
});

describe("smtp config", () => {
  it("uses Lark Mail defaults and respects EMAIL_DELIVERY_ENABLED kill-switch", () => {
    const prev = {
      EMAIL_DELIVERY_ENABLED: process.env.EMAIL_DELIVERY_ENABLED,
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASS: process.env.SMTP_PASS,
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      SMTP_FROM: process.env.SMTP_FROM,
    };
    try {
      process.env.EMAIL_DELIVERY_ENABLED = "false";
      process.env.SMTP_USER = "noreply-travelos@egimu.com";
      process.env.SMTP_PASS = "secret";
      assert.equal(getSmtpConfig(), null);

      process.env.EMAIL_DELIVERY_ENABLED = "true";
      delete process.env.SMTP_HOST;
      delete process.env.SMTP_PORT;
      delete process.env.SMTP_FROM;
      const cfg = getSmtpConfig();
      assert.ok(cfg);
      assert.equal(cfg.host, "smtp.larksuite.com");
      assert.equal(cfg.port, 465);
      assert.equal(cfg.secure, true);
      assert.equal(cfg.from, "travelOS <noreply-travelos@egimu.com>");
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
