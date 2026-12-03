// Email sender. SMTP when SMTP_URL is set (works with AWS SES SMTP), otherwise logs in dev.
import nodemailer from "nodemailer";
import { config } from "../config";
import { logger } from "../lib/logger";

const transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;
export const sentEmails: { to: string; subject: string; text: string }[] = [];

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  if (transport) {
    await transport.sendMail({ from: config.EMAIL_FROM, to, subject, text });
    return;
  }
  sentEmails.push({ to, subject, text });
  if (sentEmails.length > 200) sentEmails.shift();
  if (config.NODE_ENV === "development") console.warn(`[email:dev] to=${to} subject="${subject}"\n${text}`);
  else logger.debug("dev email captured");
}
