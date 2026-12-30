import nodemailer, { type Transporter } from "nodemailer";

const DEFAULT_SMTP_HOST = "smtp.larksuite.com";
const DEFAULT_SMTP_PORT = 465;

export interface MailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

let cachedTransporter: Transporter | null = null;
let cachedKey = "";

export function getSmtpConfig(): SmtpConfig | null {
  if (process.env.EMAIL_DELIVERY_ENABLED !== "true") return null;
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = process.env.SMTP_PASS?.trim() || "";
  if (!user || !pass) return null;
  const host = process.env.SMTP_HOST?.trim() || DEFAULT_SMTP_HOST;
  const parsedPort = Number(process.env.SMTP_PORT || DEFAULT_SMTP_PORT);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0
      ? parsedPort
      : DEFAULT_SMTP_PORT;
  const from = process.env.SMTP_FROM?.trim() || `travelOS <${user}>`;
  return {
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from,
  };
}

export function isEmailConfigured(): boolean {
  return getSmtpConfig() !== null;
}

function getTransporter(config: SmtpConfig): Transporter {
  const key = `${config.host}:${config.port}:${config.user}`;
  if (cachedTransporter && cachedKey === key) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  cachedKey = key;
  return cachedTransporter;
}

export async function sendMailOrThrow(payload: MailPayload): Promise<void> {
  const config = getSmtpConfig();
  if (!config) {
    throw new Error(
      "Pengiriman email belum aktif atau kredensial SMTP belum lengkap.",
    );
  }
  const transporter = getTransporter(config);
  await transporter.sendMail({
    from: config.from,
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
  });
}

export async function sendMail(payload: MailPayload): Promise<boolean> {
  try {
    await sendMailOrThrow(payload);
    return true;
  } catch (err) {
    console.error("[mailer] Gagal mengirim email:", {
      to: payload.to,
      subject: payload.subject,
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}
