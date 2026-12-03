// Payment in an in-app browser (Prompt 21): the checkout page opens, the provider returns to the app,
// and the app asks the API to verify (never trusts the redirect alone).
import type { PaymentStartDto } from "@healconnect/shared";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { api } from "./api";

export async function payForBooking(bookingId: string): Promise<"SUCCESSFUL" | "PENDING" | "FAILED"> {
  const start = await api.post<PaymentStartDto>("/payments/start", { bookingId });
  if (!start.checkoutUrl) return "FAILED";
  await WebBrowser.openAuthSessionAsync(start.checkoutUrl, Linking.createURL("pay/return"));
  const v = await api
    .get<{ status: string }>(`/payments/${encodeURIComponent(start.reference)}`)
    .catch(() => ({ status: "PENDING" }));
  return v.status === "SUCCESSFUL" ? "SUCCESSFUL" : v.status === "FAILED" ? "FAILED" : "PENDING";
}
