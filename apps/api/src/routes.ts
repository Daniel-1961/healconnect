// All API routers. Each feature lives in src/features/<name>.
import { Router } from "express";
import { meRouter } from "./features/account/me.routes";
import { authRouter } from "./features/auth/auth.routes";
import { discoveryRouter } from "./features/discovery/discovery.routes";
import { filesRouter } from "./features/files/files.routes";
import { healthRouter } from "./features/health/health.routes";
import { proRouter } from "./features/pro/pro.routes";

export const routes = Router();
routes.use(healthRouter);
routes.use(authRouter);
routes.use(meRouter);
routes.use(filesRouter);
routes.use(discoveryRouter);
routes.use(proRouter);
