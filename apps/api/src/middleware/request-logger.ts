// Request logger: method, path (no query string: it may hold search terms about conditions), status, time.
// Never logs bodies, headers or tokens.
import type { RequestHandler } from "express";
import { logger } from "../lib/logger";

export const requestLogger: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    // Replace UUIDs so logs do not become a per-person activity trail
    const path = req.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id");
    logger.info({ method: req.method, path, status: res.statusCode, ms: Math.round(ms) }, "request");
  });
  next();
};
