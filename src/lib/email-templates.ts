export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

interface DetailRow {
  label: string;
  value: string;
}

interface LayoutOptions {
  appUrl: string;
  headline: string;
  greeting: string;
  paragraphs: string[];
  details?: DetailRow[];
  extraHtml?: string;
  extraText?: string[];
  ctaLabel: string;
  ctaUrl: string;
  footerNote?: string;
  showPreferenceHint?: boolean;
}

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
  const details = (opts.details || []).filter((d) => d.value.trim().length > 0);
  const showPreferenceHint = opts.showPreferenceHint !== false;

  const paragraphsHtml = opts.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.58;color:#141414;">${escapeHtml(p)}</p>`,
    )
    .join("");

  const detailsHtml =
    details.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 24px 0;border-top:1px solid #D9CBBF;border-bottom:1px solid #D9CBBF;">
          ${details
            .map(
              (row) => `<tr>
                <td style="padding:10px 12px 10px 0;font-size:13px;line-height:1.45;color:#5C544D;white-space:nowrap;vertical-align:top;width:120px;">${escapeHtml(row.label)}</td>
                <td style="padding:10px 0;font-size:14px;line-height:1.45;color:#0B0B0B;font-weight:600;vertical-align:top;">${escapeHtml(row.value)}</td>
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
  </head>
  <body style="margin:0;padding:0;background-color:#FFFFFF;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#141414;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#FFFFFF;">
      <tr>
        <td align="center" style="padding:28px 16px 40px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">
            <!-- Main warm beige editorial card -->
            <tr>
              <td style="background-color:#EFE4D8;padding:36px 36px 40px 36px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="left" style="padding-bottom:28px;">
                      <span style="font-size:19px;font-weight:800;letter-spacing:-0.03em;color:#0B0B0B;">travelOS</span>
                    </td>
                    <td align="right" style="padding-bottom:28px;">
                      <a href="${escapeHtml(baseUrl)}" style="font-size:12px;font-weight:600;color:#141414;text-decoration:none;">Buka travelOS &rarr;</a>
                    </td>
                  </tr>
                </table>

                <h1 style="margin:0 0 22px 0;font-size:34px;line-height:1.1;letter-spacing:-0.03em;font-weight:800;color:#0B0B0B;">${escapeHtml(opts.headline)}</h1>

                <p style="margin:0 0 14px 0;font-size:15px;line-height:1.58;color:#141414;">${escapeHtml(opts.greeting)}</p>

                ${paragraphsHtml}

                ${detailsHtml}

                ${opts.extraHtml || ""}

                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 26px 0;">
                  <tr>
                    <td style="background-color:#0B0B0B;">
                      <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;padding:14px 26px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;letter-spacing:-0.01em;">${escapeHtml(opts.ctaLabel)}</a>
                    </td>
                  </tr>
                </table>

                <p style="margin:0;font-size:13px;line-height:1.55;color:#524B45;font-style:italic;">
                  ${escapeHtml(opts.footerNote || "Email ini dikirim otomatis oleh travelOS dan tidak menerima balasan.")}
                </p>
              </td>
            </tr>

            <!-- White brand footer below card -->
            <tr>
              <td style="background-color:#FFFFFF;padding:28px 36px 8px 36px;">
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px;">
                  <tr>
                    <td style="vertical-align:middle;padding-right:10px;">
                      <img src="${escapeHtml(logoUrl)}" alt="Egimu Travel" width="32" height="32" style="display:block;width:32px;height:32px;border-radius:6px;object-fit:cover;" />
                    </td>
                    <td style="vertical-align:middle;">
                      <span style="font-size:14px;font-weight:800;letter-spacing:-0.02em;color:#0B0B0B;">Egimu Travel</span>
                    </td>
                  </tr>
                </table>

                <p style="margin:0 0 8px 0;font-size:12px;line-height:1.55;color:#5C544D;">
                  travelOS &middot; Ruang kerja operasional Egimu Travel<br />
                  <a href="${escapeHtml(baseUrl)}" style="color:#141414;text-decoration:underline;">${escapeHtml(baseUrl.replace(/^https?:\/\//, ""))}</a>
                </p>

                ${
                  showPreferenceHint
                    ? `<p style="margin:12px 0 0 0;font-size:12px;line-height:1.5;color:#78716C;">
                        Ingin mengatur notifikasi email? Klik profil Anda di bagian bawah sidebar travelOS untuk membuka Personal Settings.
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
    "travelOS · Egimu Travel",
    "",
    opts.headline,
    "",
    opts.greeting,
    "",
    ...opts.paragraphs,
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
    ...(showPreferenceHint
      ? [
          "Atur preferensi notifikasi email melalui profil Anda di bagian bawah sidebar travelOS.",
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
    headline: "Tugas baru untuk Anda.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} baru saja menugaskan pekerjaan kepada Anda di travelOS.`,
    ],
    details: [
      { label: "Tugas", value: input.taskTitle },
      { label: "Ditugaskan oleh", value: input.actorName },
      { label: "Tenggat", value: input.due || "Belum ditentukan" },
      ...(input.contextLabel
        ? [{ label: "Terkait", value: input.contextLabel }]
        : []),
    ],
    ctaLabel: "Lihat tugas di travelOS",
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
    headline: "Tugas dipindahkan ke Anda.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} memindahkan penugasan pekerjaan berikut kepada Anda.`,
    ],
    details: [
      { label: "Tugas", value: input.taskTitle },
      { label: "Diubah oleh", value: input.actorName },
      { label: "Tenggat", value: input.due || "Belum ditentukan" },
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
    headline: "Tugas dialihkan ke anggota lain.",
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
    ctaLabel: "Lihat di travelOS",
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
    headline: `Anda ditunjuk di ${kindLabel} baru.`,
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} menambahkan Anda sebagai ${input.roleLabel} pada ${kindLabel} berikut di travelOS.`,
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
    headline: "Koreksi transaksi menunggu review.",
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `${input.actorName} mengajukan koreksi transaksi Finance yang memerlukan persetujuan admin. Ledger tetap menggunakan nominal lama hingga disetujui.`,
    ],
    details: [
      { label: "Transaksi", value: input.transactionTitle },
      { label: "Nominal diajukan", value: input.amount },
      { label: "Kategori", value: input.category },
      { label: "Alasan", value: input.reason || "-" },
      { label: "Diajukan oleh", value: input.actorName },
    ],
    ctaLabel: "Review koreksi di Finance",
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
    headline: "Anda diundang ke travelOS.",
    greeting: `Halo ${input.recipientName || "rekan"},`,
    paragraphs: [
      `${input.inviterName} mengundang Anda untuk bergabung ke ruang kerja Egimu Travel di travelOS.`,
      "Klik tombol di bawah untuk mengaktifkan akun dan mulai bekerja bersama tim.",
    ],
    ctaLabel: "Aktifkan akun travelOS",
    ctaUrl: input.activationUrl,
    footerNote:
      "Jika Anda merasa tidak mengenal undangan ini, abaikan email ini. Link aktivasi berlaku terbatas dan hanya dapat digunakan sekali.",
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
      ? `${count} pembaruan tugas untuk Anda.`
      : input.allSameCategory === "journey"
        ? `${count} penugasan Lead & Trip baru.`
        : input.allSameCategory === "finance"
          ? `${count} koreksi Finance menunggu review.`
          : `${count} pembaruan baru di travelOS.`;

  const subject =
    input.allSameCategory === "task"
      ? `[travelOS] ${count} pembaruan tugas untuk Anda`
      : input.allSameCategory === "journey"
        ? `[travelOS] ${count} penugasan Lead & Trip baru`
        : input.allSameCategory === "finance"
          ? `[travelOS] ${count} koreksi Finance menunggu review`
          : `[travelOS] ${count} pembaruan baru untuk Anda`;

  const listHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0 24px 0;border-top:1px solid #D9CBBF;">
    ${input.items
      .map(
        (item) => `<tr>
          <td style="padding:13px 0;border-bottom:1px solid #D9CBBF;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#5C544D;margin-bottom:4px;">${escapeHtml(item.badge)}</div>
            <div style="font-size:15px;font-weight:700;line-height:1.35;color:#0B0B0B;margin-bottom:3px;">
              <a href="${escapeHtml(item.url)}" style="color:#0B0B0B;text-decoration:none;">${escapeHtml(item.title)} &rarr;</a>
            </div>
            <div style="font-size:13px;line-height:1.45;color:#524B45;">${escapeHtml(item.meta)}</div>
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
    headline,
    greeting: `Halo ${input.recipientName},`,
    paragraphs: [
      `Berikut ringkasan ${count} pembaruan terbaru untuk Anda dalam 10 menit terakhir di travelOS:`,
    ],
    extraHtml: listHtml,
    extraText: listText,
    ctaLabel: "Buka travelOS",
    ctaUrl: primaryUrl,
  });

  return { subject, html, text };
}
