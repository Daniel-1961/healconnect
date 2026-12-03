// Development-only helpers for automated end-to-end tests (Prompt 23).
// Registered only when DEV_TOOLS=true AND NODE_ENV is not production (see routes.ts). Never deploy with DEV_TOOLS.
import { Router } from "express";
import { z } from "zod";
import { ah, parse } from "../../lib/validate";
import { mockSms } from "../../providers/sms";

export const devRouter = Router();

/** Last mock SMS sent to a number (for reading OTP codes in e2e tests). */
devRouter.get(
  "/dev/sms/last",
  ah(async (req, res) => {
    const { to } = parse(z.object({ to: z.string().regex(/^\+\d{8,15}$/) }), req.query);
    const last = [...mockSms.sent].reverse().find((m) => m.to === to);
    res.json({ text: last?.text ?? null });
  }),
);
