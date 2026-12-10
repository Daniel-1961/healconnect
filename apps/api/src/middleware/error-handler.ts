import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { AppError } from "../lib/errors";
import { captureError } from "../lib/sentry";
import { logger } from "../lib/logger";
import { validationError } from "../lib/validate";

interface PgError {
  code?: string;
  constraint?: string;
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
};

export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  // Safety net (PRO-01): a schema checked without parse() must still answer 400, never 500
  if (err instanceof ZodError) {
    const e = validationError(err);
    res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
    return;
  }
  // Postgres constraint errors -> friendly 409
  const pg = (err as { cause?: PgError }).cause ?? (err as PgError);
  if (pg?.code === "23P01" || pg?.code === "23505") {
    res
      .status(409)
      .json({ error: { code: "CONFLICT", message: "This was just taken. Please choose another option." } });
    return;
  }
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    res.status(tooBig ? 413 : 400).json({
      error: {
        code: tooBig ? "FILE_TOO_LARGE" : "UPLOAD_ERROR",
        message: tooBig ? "The file is too large. The limit is 10 MB." : "We could not read this upload",
      },
    });
    return;
  }
  if ((err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: { code: "TOO_LARGE", message: "The request is too large" } });
    return;
  }
  // Log only the message and route, never the request body (may contain health data).
  logger.error(
    { err: { message: (err as Error).message, stack: (err as Error).stack }, path: req.path },
    "Unhandled error",
  );
  captureError(err, { route: req.route?.path ?? req.path });
  res.status(500).json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } });
};
