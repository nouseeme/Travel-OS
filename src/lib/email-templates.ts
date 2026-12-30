export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

type IllustrationKey = "task" | "journey" | "finance" | "digest" | "invite";

interface DetailRow {
  label: string;
  value: string;
}

interface HeroStat {
  value: string;
  caption: string;
}

interface LayoutOptions {
  appUrl: string;
  eyebrow: string;
  illustration: IllustrationKey;
  headline: string;
  greeting: string;
  paragraphs: string[];
  heroStat?: HeroStat;
  details?: DetailRow[];
  extraHtml?: string;
  extraText?: string[];
  ctaLabel: string;
  ctaUrl: string;
  footerNote?: string;
  showPreferenceHint?: boolean;
}

const FONT_SERIF = "'Newsreader', Georgia, 'Times New Roman', serif";
const FONT_SANS =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function cleanBaseUrl(appUrl: string): string {
  return appUrl.replace(/\/+$/, "");
}

function renderEmailLayout(opts: LayoutOptions): { html: string; text: string } {
  const baseUrl = cleanBaseUrl(opts.appUrl);
  const logoUrl = `${baseUrl}/brand/egimu-logo.jpg`;
  const illustrationUrl = `${baseUrl}/email/${opts.illustration}.png`;
  const details = (opts.details || []).filter((d) => d.value.trim().length > 0);
  const showPreferenceHint = opts.showPreferenceHint !== false;
  const hostDisplay = baseUrl.replace(/^https?:\/\//, "");

  const paragraphsHtml = opts.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.68;color:#332D30;">${escapeHtml(p)}</p>`,
    )
    .join("");

  const heroStatHtml = opts.heroStat
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 8px 0;">
        <tr>
          <td>
            <div style="font-family:${FONT_SANS};font-size:12px;font-weight:600;color:#736C6F;margin-bottom:6px;">${escapeHtml(opts.heroStat.caption)}</div>
            <div style="font-family:${FONT_SANS};font-size:56px;line-height:1;font-weight:500;letter-spacing:-0.04em;color:#1C1618;font-variant-numeric:tabular-nums;">${escapeHtml(opts.heroStat.value)}</div>
          </td>
        </tr>
      </table>`
    : "";

  const detailsHtml =
    details.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 8px 0;border-top:1px solid #EBE7E2;">
          ${details
            .map(
              (row) => `<tr>
                <td style="padding:12px 16px 12px 0;border-bottom:1px solid #EBE7E2;font-family:${FONT_SANS};font-size:12.5px;line-height:1.5;color:#756E71;white-space:nowrap;vertical-align:top;width:136px;">${escapeHtml(row.label)}</td>
                <td style="padding:12px 0;border-bottom:1px solid #EBE7E2;font-family:${FONT_SANS};font-size:14px;line-height:1.5;color:#1C1618;font-weight:600;vertical-align:top;">${escapeHtml(row.value)}</td>
              </tr>`,
            )
            .join("")}
        </table>`
      : "";

  const html = `<!DOCTYPE html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(opts.headline)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  </head>
  <body style="margin:0;padding:0;background-color:#FFFFFF;font-family:${FONT_SANS};-webkit-font-smoothing:antialiased;color:#1C1618;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#FFFFFF;">
      <tr>
        <td align="center" style="padding:40px 20px 56px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">
            <!-- Top Editorial Header (Vercel Wrapped rhythm) -->
            <tr>
              <td style="padding-bottom:36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="left" style="vertical-align:middle;">
                      <table role="presentation" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;padding-right:10px;">
                            <img src="${escapeHtml(logoUrl)}" alt="Egimu Travel" width="26" height="26" style="display:block;width:26px;height:26px;border-radius:6px;object-fit:cover;" />
                          </td>
                          <td style="vertical-align:middle;">
                            <span style="font-family:${FONT_SANS};font-size:15px;font-weight:700;letter-spacing:-0.02em;color:#1C1618;">travelOS</span>
                          </td>
                        </tr>
                      </table>
                    </td>
                    <td align="right" style="vertical-align:middle;">
                      <span style="font-family:${FONT_SANS};font-size:11px;font-weight:600;letter-spacing:0.11em;text-transform:uppercase;color:#787174;">${escapeHtml(opts.eyebrow)}</span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Custom Flat-Vector Editorial Illustration (Sincerely Mail rhythm) -->
            <tr>
              <td style="padding-bottom:26px;">
                <img src="${escapeHtml(illustrationUrl)}" alt="${escapeHtml(opts.eyebrow)}" width="136" height="100" style="display:block;width:136px;height:100px;border:0;outline:none;" />
              </td>
            </tr>

            <!-- Editorial Serif Display Headline -->
            <tr>
              <td style="padding-bottom:20px;">
                <h1 style="margin:0;font-family:${FONT_SERIF};font-size:38px;line-height:1.12;letter-spacing:-0.025em;font-weight:500;color:#1C1618;">${escapeHtml(opts.headline)}</h1>
              </td>
            </tr>

            <!-- Body Copy & Content -->
            <tr>
              <td style="padding-bottom:32px;">
                <p style="margin:0 0 12px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:#1C1618;font-weight:600;">${escapeHtml(opts.greeting)}</p>
                ${paragraphsHtml}
                ${heroStatHtml}
                ${detailsHtml}
                ${opts.extraHtml || ""}
              </td>
            </tr>

            <!-- Signature Bottom Action Row (Sincerely Mail hairline + pill CTA) -->
            <tr>
              <td style="border-top:1.5px solid #1C1618;padding-top:22px;padding-bottom:36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="left" style="vertical-align:middle;padding-right:16px;">
                      <div style="font-family:${FONT_SANS};font-size:15px;font-weight:700;letter-spacing:-0.015em;color:#1C1618;">Egimu Travel</div>
                      <div style="font-family:${FONT_SANS};font-size:12px;color:#736C6F;margin-top:2px;">${escapeHtml(opts.footerNote || "Notifikasi otomatis · tanpa balasan")}</div>
                    </td>
                    <td align="right" style="vertical-align:middle;white-space:nowrap;">
                      <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;background-color:#23191D;color:#FFFFFF;font-family:${FONT_SANS};font-size:13.5px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:999px;letter-spacing:-0.01em;">${escapeHtml(opts.ctaLabel)} &rarr;</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Quiet Workspace & Confidentiality Footer -->
            <tr>
              <td style="border-top:1px solid #EFECE8;padding-top:20px;">
                <p style="margin:0 0 8px 0;font-family:${FONT_SANS};font-size:12px;line-height:1.6;color:#787174;">
                  travelOS &middot; Ruang kerja operasional Egimu Travel &middot;
                  <a href="${escapeHtml(baseUrl)}" style="color:#1C1618;text-decoration:underline;">${escapeHtml(hostDisplay)}</a>
                </p>
                <p style="margin:0 0 6px 0;font-family:${FONT_SANS};font-size:11.5px;line-height:1.6;color:#8E878A;">
                  Pemberitahuan kerahasiaan: Email ini beserta seluruh informasi di dalamnya bersifat rahasia dan hanya ditujukan bagi penerima internal Egimu Travel. Mohon menjaga integritas data dan tidak meneruskan atau menyebarluaskan isi email ini tanpa izin.
                </p>
                ${
                  showPreferenceHint
                    ? `<p style="margin:6px 0 0 0;font-family:${FONT_SANS};font-size:11.5px;line-height:1.6;color:#9A9396;">
                        Preferensi notifikasi email dapat diatur melalui profil Anda di bagian bawah sidebar travelOS (Personal Settings).
                      </p>`
                    : ""
                }
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textLines = [
    `travelOS · ${opts.eyebrow}`,
    "",
    opts.headline,
    "",
    opts.greeting,
    "",
    ...opts.paragraphs,
    ...(opts.heroStat
      ? ["", `${opts.heroStat.caption}: ${opts.heroStat.value}`]
      : []),
    ...(details.length > 0
      ? ["", ...details.map((d) => `- ${d.label}: ${d.value}`)]
      : []),
    ...(opts.extraText && opts.extraText.length > 0
      ? ["", ...opts.extraText]
      : []),
    "",
    `${opts.ctaLabel}: ${opts.ctaUrl}`,
    "",
    opts.footerNote ||
      "Email ini dikirim otomatis oleh travelOS dan tidak menerima balasan.",
    "Pemberitahuan kerahasiaan: Email ini bersifat rahasia dan ditujukan khusus bagi penerima internal Egimu Travel. Mohon tidak meneruskan atau menyebarluaskan isi email ini tanpa izin.",
    ...(showPreferenceHint
      ? [
          "Preferensi notifikasi email dapat diatur melalui profil Anda di bagian bawah sidebar travelOS (Personal Settings).",
        ]
      : []),
  ];

  return { html, text: textLines.join("\n") };
}

export function taskAssignedEmail(input: {
  appUrl: string;
  recipientName: string;
  actorName: string;
  taskTitle: string;
  due?: string;
  contextLabel?: string;
  targetUrl: string;
}): EmailContent {
  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: "Tugas Baru",
    illustration: "task",
    headline: "Ada tugas baru yang menunggu Anda.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} baru saja menugaskan pekerjaan berikut kepada Anda di travelOS.`,
    ],
    details: [
      { label: "Tugas", value: input.taskTitle },
      { label: "Ditugaskan oleh", value: input.actorName },
      { label: "Deadline", value: input.due || "Belum ditentukan" },
      ...(input.contextLabel
        ? [{ label: "Terkait", value: input.contextLabel }]
        : []),
    ],
    ctaLabel: "Lihat tugas",
    ctaUrl: input.targetUrl,
  });
  return {
    subject: `[travelOS] Tugas baru: ${input.taskTitle}`,
    html,
    text,
  };
}

export function taskReassignedInEmail(input: {
  appUrl: string;
  recipientName: string;
  actorName: string;
  taskTitle: string;
  due?: string;
  contextLabel?: string;
  targetUrl: string;
}): EmailContent {
  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: "Penugasan Ulang",
    illustration: "task",
    headline: "Tugas ini sekarang berada di tangan Anda.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} memindahkan penugasan pekerjaan berikut kepada Anda.`,
    ],
    details: [
      { label: "Tugas", value: input.taskTitle },
      { label: "Diubah oleh", value: input.actorName },
      { label: "Deadline", value: input.due || "Belum ditentukan" },
      ...(input.contextLabel
        ? [{ label: "Terkait", value: input.contextLabel }]
        : []),
    ],
    ctaLabel: "Buka tugas",
    ctaUrl: input.targetUrl,
  });
  return {
    subject: `[travelOS] Tugas dipindahkan ke Anda: ${input.taskTitle}`,
    html,
    text,
  };
}

export function taskReassignedOutEmail(input: {
  appUrl: string;
  recipientName: string;
  actorName: string;
  newAssigneeName: string;
  taskTitle: string;
  contextLabel?: string;
  targetUrl: string;
}): EmailContent {
  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: "Tugas Dialihkan",
    illustration: "task",
    headline: "Tugas dialihkan ke anggota tim lain.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} memindahkan tugas berikut dari Anda ke ${input.newAssigneeName}. Anda tidak lagi menjadi penanggung jawab tugas ini.`,
    ],
    details: [
      { label: "Tugas", value: input.taskTitle },
      { label: "Penanggung jawab baru", value: input.newAssigneeName },
      { label: "Diubah oleh", value: input.actorName },
      ...(input.contextLabel
        ? [{ label: "Terkait", value: input.contextLabel }]
        : []),
    ],
    ctaLabel: "Lihat detail",
    ctaUrl: input.targetUrl,
  });
  return {
    subject: `[travelOS] Tugas dialihkan: ${input.taskTitle}`,
    html,
    text,
  };
}

export function journeyAssignedEmail(input: {
  appUrl: string;
  recipientName: string;
  actorName: string;
  kind: "lead" | "trip";
  journeyName: string;
  clientName?: string;
  roleLabel: "PIC" | "Anggota tim";
  targetUrl: string;
}): EmailContent {
  const kindLabel = input.kind === "lead" ? "Lead" : "Trip";
  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: `${kindLabel} · ${input.roleLabel}`,
    illustration: "journey",
    headline: `Anda ditambahkan ke ${kindLabel} baru.`,
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} menunjuk Anda sebagai ${input.roleLabel} pada ${kindLabel} berikut di travelOS.`,
    ],
    details: [
      { label: kindLabel, value: input.journeyName },
      { label: "Peran Anda", value: input.roleLabel },
      ...(input.clientName ? [{ label: "Klien", value: input.clientName }] : []),
      { label: "Ditambahkan oleh", value: input.actorName },
    ],
    ctaLabel: `Buka ${kindLabel}`,
    ctaUrl: input.targetUrl,
  });
  return {
    subject: `[travelOS] ${input.roleLabel} ${kindLabel}: ${input.journeyName}`,
    html,
    text,
  };
}

export function financeCorrectionEmail(input: {
  appUrl: string;
  recipientName: string;
  actorName: string;
  transactionTitle: string;
  amount: string;
  category: string;
  reason: string;
  targetUrl: string;
}): EmailContent {
  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: "Koreksi Finance",
    illustration: "finance",
    headline: "Koreksi transaksi menunggu persetujuan.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} mengajukan koreksi transaksi Finance yang memerlukan tinjauan admin. Ledger tetap menggunakan nominal lama hingga disetujui.`,
    ],
    details: [
      { label: "Transaksi", value: input.transactionTitle },
      { label: "Nominal diajukan", value: input.amount },
      { label: "Kategori", value: input.category },
      { label: "Alasan", value: input.reason || "-" },
      { label: "Diajukan oleh", value: input.actorName },
    ],
    ctaLabel: "Review Finance",
    ctaUrl: input.targetUrl,
  });
  return {
    subject: `[travelOS] Pengajuan koreksi Finance: ${input.transactionTitle}`,
    html,
    text,
  };
}

export function invitationEmail(input: {
  appUrl: string;
  recipientName: string;
  inviterName: string;
  activationUrl: string;
}): EmailContent {
  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: "Undangan Workspace",
    illustration: "invite",
    headline: "Selamat datang di ruang kerja Egimu Travel.",
    greeting: `Halo ${input.recipientName || "rekan"},`,
    paragraphs: [
      `${input.inviterName} mengundang Anda untuk bergabung ke travelOS. Aktifkan akun Anda lewat tombol di bawah untuk mulai berkolaborasi bersama tim.`,
    ],
    ctaLabel: "Aktifkan akun",
    ctaUrl: input.activationUrl,
    footerNote: "Link aktivasi berlaku terbatas · sekali pakai",
    showPreferenceHint: false,
  });
  return {
    subject: "[travelOS] Undangan bergabung ke workspace Egimu Travel",
    html,
    text,
  };
}

export interface DigestItem {
  badge: string;
  title: string;
  meta: string;
  url: string;
}

export function digestEmail(input: {
  appUrl: string;
  recipientName: string;
  items: DigestItem[];
  allSameCategory?: "task" | "journey" | "finance" | null;
}): EmailContent {
  const count = input.items.length;
  const headline =
    input.allSameCategory === "task"
      ? "Ringkasan tugas terbaru untuk Anda."
      : input.allSameCategory === "journey"
        ? "Penugasan Lead & Trip terbaru."
        : input.allSameCategory === "finance"
          ? "Koreksi Finance menunggu review."
          : "Ringkasan pembaruan terbaru Anda.";

  const statCaption =
    input.allSameCategory === "task"
      ? "Tugas baru"
      : input.allSameCategory === "journey"
        ? "Lead & Trip baru"
        : input.allSameCategory === "finance"
          ? "Pengajuan koreksi"
          : "Pembaruan baru";

  const subject =
    input.allSameCategory === "task"
      ? `[travelOS] ${count} pembaruan tugas untuk Anda`
      : input.allSameCategory === "journey"
        ? `[travelOS] ${count} penugasan Lead & Trip baru`
        : input.allSameCategory === "finance"
          ? `[travelOS] ${count} koreksi Finance menunggu review`
          : `[travelOS] ${count} pembaruan baru untuk Anda`;

  const listHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 4px 0;border-top:1px solid #EBE7E2;">
    ${input.items
      .map(
        (item, idx) => `<tr>
          <td style="padding:15px 14px 15px 0;border-bottom:1px solid #EBE7E2;vertical-align:top;width:28px;font-family:${FONT_SERIF};font-size:17px;font-weight:500;color:#8E878A;">${idx + 1}.</td>
          <td style="padding:15px 0;border-bottom:1px solid #EBE7E2;vertical-align:top;">
            <div style="font-family:${FONT_SANS};font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.09em;color:#EA4C2A;margin-bottom:4px;">${escapeHtml(item.badge)}</div>
            <div style="font-family:${FONT_SANS};font-size:15px;font-weight:600;line-height:1.4;color:#1C1618;margin-bottom:3px;">
              <a href="${escapeHtml(item.url)}" style="color:#1C1618;text-decoration:none;">${escapeHtml(item.title)} &rarr;</a>
            </div>
            <div style="font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:#6E676A;">${escapeHtml(item.meta)}</div>
          </td>
        </tr>`,
      )
      .join("")}
  </table>`;

  const listText = input.items.map(
    (item, idx) =>
      `${idx + 1}. [${item.badge}] ${item.title}\n   ${item.meta}\n   ${item.url}`,
  );

  const primaryUrl =
    input.allSameCategory === "finance"
      ? `${cleanBaseUrl(input.appUrl)}/finance`
      : `${cleanBaseUrl(input.appUrl)}/home`;

  const { html, text } = renderEmailLayout({
    appUrl: input.appUrl,
    eyebrow: "Pembaruan",
    illustration: "digest",
    headline,
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      "Berikut ringkasan pembaruan terbaru untuk Anda di travelOS.",
    ],
    heroStat: {
      value: String(count),
      caption: statCaption,
    },
    extraHtml: listHtml,
    extraText: listText,
    ctaLabel: "Buka travelOS",
    ctaUrl: primaryUrl,
  });

  return { subject, html, text };
}
