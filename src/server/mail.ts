import { createTransport } from "nodemailer";
import { config } from "@/server/config";
import { AppError } from "@/server/http/errors";

export interface SendMailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Minimal SMTP sender. Used by the redacted sitter handoff email action.
 * Never logs message contents or addresses.
 */
export async function sendMail(input: SendMailInput): Promise<void> {
  if (!config.SMTP_URL || !config.MAIL_FROM) {
    throw new AppError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Email isn't set up yet. Download or print the handoff instead.",
    );
  }

  const transport = createTransport(config.SMTP_URL);
  try {
    await transport.sendMail({
      from: config.MAIL_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
  } finally {
    if (typeof transport.close === "function") transport.close();
  }
}
