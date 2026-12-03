// Admin-editable settings stored in app_settings (commission, policy, matching weights, call center number).
import { eq } from "drizzle-orm";
import { config } from "../config";
import { db } from "../db";
import { appSettings } from "../db/schema";
import { type CancellationPolicy, DEFAULT_POLICY } from "../features/booking/policy";

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return (row?.value as T | undefined) ?? fallback;
}

export async function setSetting(key: string, value: unknown) {
  await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

export const getCommissionPercent = () => getSetting<number>("platform_commission_percent", config.PLATFORM_COMMISSION_PERCENT);
export const getCancellationPolicy = () => getSetting<CancellationPolicy>("cancellation_policy", DEFAULT_POLICY);
