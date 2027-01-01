import { describe, expect, it } from "vitest";
import { sendMail } from "@/server/mail";
import { errorEnvelope } from "@/server/http/api";
import { AppError } from "@/server/http/errors";

describe("mail sender configuration guard", () => {
  it("throws the documented 503 email_not_configured error when SMTP is absent", async () => {
    await expect(
      sendMail({
        to: "sitter@example.com",
        subject: "Pet care instructions",
        html: "<p>Handoff</p>",
        text: "Handoff",
      }),
    ).rejects.toMatchObject({
      status: 503,
      code: "EMAIL_NOT_CONFIGURED",
      message: "Email isn't set up yet. Download or print the handoff instead.",
    });
  });

  it("maps the mail configuration error to the documented API envelope", async () => {
    const error = new AppError(
      503,
      "EMAIL_NOT_CONFIGURED",
      "Email isn't set up yet. Download or print the handoff instead.",
    );
    const response = errorEnvelope(error, "req-test");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "email_not_configured",
        message: "Email isn't set up yet. Download or print the handoff instead.",
      },
    });
  });
});
