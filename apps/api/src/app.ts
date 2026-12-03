import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { config, isTest } from "./config";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { requestLogger } from "./middleware/request-logger";
import { routes } from "./routes";

declare module "http" {
  interface IncomingMessage {
    rawBody?: Buffer;
  }
}

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(helmet());
  const origins = config.CORS_ORIGINS.split(",").map((o) => o.trim());
  app.use(cors({ origin: origins, credentials: true }));
  // Keep the raw body for webhook signature checks (Prompt 8)
  app.use(
    express.json({
      limit: "1mb",
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(cookieParser());
  if (!isTest) app.use(requestLogger);

  // General rate limit. Auth routes add a stricter one.
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: isTest ? 10_000 : 300,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: { error: { code: "RATE_LIMITED", message: "Too many requests. Please wait a minute." } },
    }),
  );

  app.use(routes);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
