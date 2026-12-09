// Zod helpers for Express. Every API input is validated (Prompt 0).
import type { NextFunction, Request, Response } from "express";
import type { ZodError, ZodIssue, ZodTypeAny, z } from "zod";
import { AppError, badRequest } from "./errors";

/** One invalid field, in a form the apps can translate (CON-05): a field path and a Zod issue code. */
export interface FieldError {
  field: string;
  code: ZodIssue["code"];
  minimum?: number;
  maximum?: number;
  message: string; // English, for developers; apps show their own translated text
}

function fieldError(issue: ZodIssue): FieldError {
  const out: FieldError = { field: issue.path.join("."), code: issue.code, message: issue.message };
  if (issue.code === "too_small" && typeof issue.minimum === "number") out.minimum = issue.minimum;
  if (issue.code === "too_big" && typeof issue.maximum === "number") out.maximum = issue.maximum;
  return out;
}

/** 400 VALIDATION_ERROR with every invalid field (PRO-01, CON-05). */
export function validationError(error: ZodError): AppError {
  const first = error.issues[0];
  const field = first?.path.join(".");
  return badRequest(
    field ? `${field}: ${first?.message}` : (first?.message ?? "Invalid input"),
    "VALIDATION_ERROR",
    { ...error.flatten(), fields: error.issues.map(fieldError) },
  );
}

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw validationError(result.error);
  return result.data;
}

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown;

/** Wrap async route handlers so thrown errors reach the error handler. */
export const ah =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
