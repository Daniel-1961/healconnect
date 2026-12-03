// Logger with redaction. Never log passwords, tokens, health data or card data (Prompt 0).
import pino from "pino";

export const REDACT_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "accessToken",
  "refreshToken",
  "*.refreshToken",
  "code",
  "*.code",
  "totp",
  "*.totp",
  "body.body",
  "*.notes",
  "*.clientNote",
  "*.reason",
  "*.phone",
  "*.accountNumber",
  "*.items",
  "*.cardNumber",
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
];

export const logger = pino({
  level: process.env.NODE_ENV === "test" ? "silent" : (process.env.LOG_LEVEL ?? "info"),
  redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  base: { service: "healconnect-api" },
});
