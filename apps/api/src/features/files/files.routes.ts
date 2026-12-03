// Serves files behind signed, expiring links (5 minutes). Content is decrypted on the fly.
import { Router } from "express";
import { notFound } from "../../lib/errors";
import { ah } from "../../lib/validate";
import { getStorage, verifyFileToken } from "../../providers/storage";

export const filesRouter = Router();

filesRouter.get(
  "/files/:token",
  ah(async (req, res) => {
    const f = verifyFileToken(req.params.token!);
    if (!f) throw notFound("This link has expired", "LINK_EXPIRED");
    const data = await getStorage().get(f.key);
    res.setHeader("Content-Type", f.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(f.fileName)}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(data);
  }),
);
