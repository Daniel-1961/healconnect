// All API routers. Each feature lives in src/features/<name>.
import { Router } from "express";
import { healthRouter } from "./features/health/health.routes";

export const routes = Router();
routes.use(healthRouter);
