// Test environment. Uses a separate database: healconnect_test.
process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://healconnect:healconnect@localhost:5432/healconnect_test";
process.env.JWT_ACCESS_SECRET = "test-access-secret";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
process.env.DISABLE_QUEUES = "true";
process.env.PAYMENT_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock"; // never real SMS from tests, whatever the shell has set
process.env.CHAPA_WEBHOOK_SECRET = "test-webhook-secret";
process.env.FEATURE_PRESCRIPTIONS = "true";
process.env.VOICE_WEBHOOK_SECRET = "test-voice-secret";
process.env.API_URL = "http://localhost:4000";
