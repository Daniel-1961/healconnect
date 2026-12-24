// Environment config, validated once at startup. Fails fast with a clear message.
import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  CORS_ORIGINS: z.string().default("http://localhost:5173,http://localhost:5174"),
  WEB_URL: z.string().url().default("http://localhost:5173"),
  API_URL: z.string().url().default("http://localhost:4000"),
  // Public address payment providers call back (webhooks). Change it when deployed; defaults to API_URL.
  PUBLIC_API_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_ACCESS_SECRET: z.string().min(8),
  JWT_REFRESH_SECRET: z.string().min(8),
  DATA_ENCRYPTION_KEY: z.string().optional().default(""),
  SMS_PROVIDER: z.enum(["mock", "smsethiopia"]).default("mock"),
  SMSETHIOPIA_API_KEY: z.string().optional().default(""),
  SMSETHIOPIA_API_URL: z.string().url().default("https://smsethiopia.com/api/v2/sms/send"),
  // Safety caps for real SMS: messages per day (Addis time, 0 = no cap) and requests in flight at once
  SMS_DAILY_MAX: z.coerce.number().int().min(0).default(2000),
  SMS_CONCURRENCY: z.coerce.number().int().min(1).max(200).default(5),
  // Local/staging only: comma-separated numbers that get real SMS; every other number gets the mock SMS
  SMS_TEST_PHONES: z.string().optional().default(""),
  VOICE_PROVIDER: z.enum(["mock"]).default("mock"),
  VOICE_WEBHOOK_SECRET: z.string().optional().default(""),
  SMTP_URL: z.string().optional().default(""),
  EMAIL_FROM: z.string().default("HealConnect <no-reply@healconnect.et>"),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  PAYMENT_PROVIDER: z.enum(["mock", "chapa"]).default("mock"),
  CHAPA_SECRET_KEY: z.string().optional().default(""),
  CHAPA_WEBHOOK_SECRET: z.string().optional().default(""),
  CHAPA_BASE_URL: z.string().url().default("https://api.chapa.co/v1"),
  // Transfer approval ("URL verification" in Chapa's dashboard): Chapa asks our server before each transfer.
  // Empty: every approval request is refused (keep email OTP in Chapa until this is set).
  CHAPA_APPROVAL_SECRET: z.string().optional().default(""),
  // Also require the Chapa-Signature header to match. Turn off only if Chapa signs differently than expected;
  // a transfer is still approved only when it matches one of our own payouts.
  CHAPA_APPROVAL_REQUIRE_SIGNATURE: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => v !== "false" && v !== "0"),
  PLATFORM_COMMISSION_PERCENT: z.coerce.number().min(0).max(100).default(15),
  LIVEKIT_URL: z.string().default("ws://localhost:7880"),
  LIVEKIT_API_KEY: z.string().default("devkey"),
  LIVEKIT_API_SECRET: z.string().default("secret"),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  S3_ENDPOINT: z.string().optional().default(""),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("healconnect-private"),
  S3_ACCESS_KEY: z.string().optional().default(""),
  S3_SECRET_KEY: z.string().optional().default(""),
  FEATURE_PRESCRIPTIONS: bool,
  DISABLE_QUEUES: bool, // tests run jobs inline
  DEV_TOOLS: bool, // e2e helpers; refused in production
  SENTRY_DSN: z.string().optional().default(""),
  SENTRY_ENVIRONMENT: z.string().default("development"),
  ALLOW_MOCK_PROVIDERS: bool, // staging only: allow mock SMS/payments with NODE_ENV=production
  AUTH_RATE_LIMIT: z.coerce.number().int().min(5).max(1000).default(30), // auth requests per 15 minutes per IP
  // How far ahead a client must book. 120 for real use; 0 on a demo so a session can be booked and joined today
  BOOKING_MIN_NOTICE_MINUTES: z.coerce.number().int().min(0).max(1440).default(120),
});

// On AWS the password comes from the RDS-managed secret (rotated by AWS), so DATABASE_URL is built
// from DB_HOST, DB_USER and DB_PASSWORD when it is not set. TLS is required in that case.
if (!process.env.DATABASE_URL && process.env.DB_HOST && process.env.DB_USER && process.env.DB_PASSWORD) {
  const user = encodeURIComponent(process.env.DB_USER);
  const pass = encodeURIComponent(process.env.DB_PASSWORD);
  process.env.DATABASE_URL = `postgresql://${user}:${pass}@${process.env.DB_HOST}:${process.env.DB_PORT ?? "5432"}/${process.env.DB_NAME ?? "healconnect"}?sslmode=require`;
}

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment. See apps/api/.env.example");
}

export const config = parsed.data;
export const isProd = config.NODE_ENV === "production";
/** Where payment providers send callbacks and webhooks. */
export const publicApiUrl = (config.PUBLIC_API_URL ?? config.API_URL).replace(/\/+$/, "");
if (isProd && config.DEV_TOOLS) throw new Error("DEV_TOOLS must never be enabled in production");
// Production secrets must be long and random (Prompt 24): openssl rand -base64 48
if (isProd) {
  for (const [name, value] of [
    ["JWT_ACCESS_SECRET", config.JWT_ACCESS_SECRET],
    ["JWT_REFRESH_SECRET", config.JWT_REFRESH_SECRET],
  ] as const) {
    if (value.length < 32) throw new Error(`${name} must be at least 32 characters in production`);
  }
  if (config.JWT_ACCESS_SECRET === config.JWT_REFRESH_SECRET)
    throw new Error("JWT access and refresh secrets must be different");
  // A production launch with mock SMS would accept sign-ups but never deliver one-time codes
  if (!config.ALLOW_MOCK_PROVIDERS && (config.SMS_PROVIDER === "mock" || config.PAYMENT_PROVIDER === "mock"))
    throw new Error(
      "Production needs real SMS and payment providers (set ALLOW_MOCK_PROVIDERS=true only on staging)",
    );
  if (config.SMS_PROVIDER === "smsethiopia" && !config.SMSETHIOPIA_API_KEY)
    throw new Error("SMS_PROVIDER=smsethiopia needs SMSETHIOPIA_API_KEY");
  // A test-phone list in production would silently stop SMS to every real client
  if (!config.ALLOW_MOCK_PROVIDERS && config.SMS_TEST_PHONES)
    throw new Error("SMS_TEST_PHONES is for local and staging only; remove it in production");
  // Without the key every payment fails; without the webhook secret Chapa's callbacks are ignored
  if (config.PAYMENT_PROVIDER === "chapa" && (!config.CHAPA_SECRET_KEY || !config.CHAPA_WEBHOOK_SECRET))
    throw new Error("PAYMENT_PROVIDER=chapa needs CHAPA_SECRET_KEY and CHAPA_WEBHOOK_SECRET");
  // The local dev keys are public: anyone knowing them could create tokens for any session room
  if (config.LIVEKIT_API_KEY === "devkey" || config.LIVEKIT_API_SECRET === "secret")
    throw new Error("Set real LIVEKIT_API_KEY and LIVEKIT_API_SECRET in production (not the dev defaults)");
  if (!/^wss:\/\//.test(config.LIVEKIT_URL))
    throw new Error("LIVEKIT_URL must be a secure wss:// address in production");
}
export const isTest = config.NODE_ENV === "test";
