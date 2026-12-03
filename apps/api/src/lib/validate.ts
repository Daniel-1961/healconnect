// Zod helpers for Express. Every API input is validated (Prompt 0).
import type { NextFunction, Request, Response } from "express";
import type { ZodTypeAny, z } from "zod";
import { badRequest } from "./errors";

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const first = result.error.issues[0];
    const field = first?.path.join(".");
    throw badRequest(
      field ? `${field}: ${first?.message}` : (first?.message ?? "Invalid input"),
      "VALIDATION_ERROR",
      result.error.flatten(),
    );
  }
  return result.data;
}

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown;

/** Wrap async route handlers so thrown errors reach the error handler. */
export const ah =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
