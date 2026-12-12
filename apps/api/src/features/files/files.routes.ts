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
    const storage = getStorage();
    if (!(await storage.exists(f.key))) throw notFound("This file is no longer available", "FILE_GONE");
    const data = await storage.get(f.key);
    res.setHeader("Content-Type", f.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(f.fileName)}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Accept-Ranges", "bytes");
    // Audio players (Safari always, Chrome when seeking) ask for byte ranges and expect 206
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && (range[1] || range[2])) {
      const size = data.length;
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start);
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        res.setHeader("Content-Range", `bytes */${size}`);
        res.status(416).end();
        return;
      }
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      res.status(206).send(data.subarray(start, end + 1));
      return;
    }
    res.send(data);
  }),
);
