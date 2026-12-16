// Care plan requests shared by the professional and client screens.
import {
  type CareDecisionDueDto,
  type CarePlanDto,
  type CarePlanItemType,
  type CarePlanTool,
  type SessionType,
  TIMEZONE_ADDIS,
} from "@healconnect/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

export type ProCareFilter = "attention" | "waiting" | "active" | "all";

export interface PlanItemInput {
  type: CarePlanItemType;
  dueAt: string;
  sessionType?: SessionType;
  tool?: CarePlanTool;
  articleId?: string;
  task?: string;
}
export interface PlanInput {
  message: string;
  goals: string[];
  items: PlanItemInput[];
}

export const proCareKeys = {
  all: ["pro-care"] as const,
  list: (filter: ProCareFilter) => ["pro-care", "list", filter] as const,
  one: (id: string) => ["pro-care", "one", id] as const,
  forBooking: (bookingId: string) => ["pro-care", "booking", bookingId] as const,
  decisions: ["pro-care", "decisions"] as const,
};

export const useProCarePlans = (filter: ProCareFilter) =>
  useQuery({
    queryKey: proCareKeys.list(filter),
    queryFn: () => api.get<CarePlanDto[]>("/pro/care-plans", { filter }),
    refetchInterval: 60_000,
  });

export const useProCarePlan = (id: string) =>
  useQuery({
    queryKey: proCareKeys.one(id),
    queryFn: () => api.get<CarePlanDto>(`/pro/care-plans/${id}`),
    enabled: !!id,
  });

/** The plan (or "no follow-up" decision) made for one session, or null when nothing is decided yet. */
export const useProCarePlanForBooking = (bookingId: string, enabled = true) =>
  useQuery({
    queryKey: proCareKeys.forBooking(bookingId),
    queryFn: async () => (await api.get<CarePlanDto[]>("/pro/care-plans", { bookingId }))[0] ?? null,
    enabled: enabled && !!bookingId,
  });

export const useCareDecisionsDue = () =>
  useQuery({
    queryKey: proCareKeys.decisions,
    queryFn: () => api.get<CareDecisionDueDto[]>("/pro/care-plans/decisions-due"),
    refetchInterval: 5 * 60_000,
  });

export function useRefreshProCare() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: proCareKeys.all });
}

// ---------- dates ----------
// Due dates are whole days in Addis Ababa time. A step is due at noon that day, so it shows as the same
// day for nearby time zones too.
const ymd = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE_ADDIS,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const toAddisDay = (d: Date | string) => ymd.format(new Date(d));
export const fromAddisDay = (day: string) => `${day}T12:00:00+03:00`;
export const addisDayIn = (days: number) => toAddisDay(new Date(Date.now() + days * 86_400_000));

// ---------- client ----------
export const clientCareKeys = {
  all: ["care"] as const,
  list: ["care", "list"] as const,
  one: (id: string) => ["care", "one", id] as const,
};

export const useMyCarePlans = () =>
  useQuery({ queryKey: clientCareKeys.list, queryFn: () => api.get<CarePlanDto[]>("/care-plans") });

export const useMyCarePlan = (id: string) =>
  useQuery({
    queryKey: clientCareKeys.one(id),
    queryFn: () => api.get<CarePlanDto>(`/care-plans/${id}`),
    enabled: !!id,
  });

export function useRefreshMyCare() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: clientCareKeys.all });
}

/** Self-check address for an assessment step: the answers go to the plan, not the self-check history. */
export const assessmentPath = (planId: string, itemId: string, tool: "PHQ9" | "GAD7") =>
  `/self-help/check/${tool === "PHQ9" ? "phq9" : "gad7"}?plan=${planId}&item=${itemId}`;
