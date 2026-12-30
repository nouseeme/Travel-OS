import { sendMailOrThrow } from "../src/lib/mailer";
import { taskAssignedEmail } from "../src/lib/email-templates";

const target = process.argv[2];
if (!target || !target.includes("@")) {
  console.error(
    "Usage: npx tsx --env-file=.env.local scripts/test-email.ts <email-tujuan>",
  );
  process.exit(1);
}

const appUrl = process.env.APP_URL || "http://127.0.0.1:3000";
const sample = taskAssignedEmail({
  appUrl,
  recipientName: "Tim Egimu",
  actorName: "travelOS System",
  taskTitle: "Verifikasi koneksi SMTP Lark Mail",
  due: "2026-12-31",
  contextLabel: "Setup Notifikasi Email",
  targetUrl: `${appUrl.replace(/\/+$/, "")}/home`,
});

sendMailOrThrow({
  to: target,
  ...sample,
})
  .then(() => {
    console.log(`Email tes berhasil dikirim ke ${target}`);
  })
  .catch((err) => {
    console.error("Gagal mengirim email tes:", err);
    process.exit(1);
  });
