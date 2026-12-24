import type {
  OrgAreaDto,
  OrgBookingDto,
  OrgCalendarDto,
  OrgFeeDto,
  OrgLiveDto,
  OrgManagersDto,
  OrgMemberDto,
  OrgShiftDto,
  ProOrgMembershipDto,
} from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";

export const orgKeys = {
  area: ["org-area"] as const,
  members: ["org-members"] as const,
  managers: ["org-managers"] as const,
  mine: ["pro-org-memberships"] as const,
  calendar: ["org-calendar"] as const,
  fees: ["org-fees"] as const,
  live: ["org-live"] as const,
  bookings: (scope: "upcoming" | "past") => ["org-bookings", scope] as const,
};

export const useOrgArea = () =>
  useQuery({ queryKey: orgKeys.area, queryFn: () => api.get<OrgAreaDto>("/org"), retry: false });
export const useOrgMembers = () =>
  useQuery({ queryKey: orgKeys.members, queryFn: () => api.get<OrgMemberDto[]>("/org/members") });
export const useOrgManagers = () =>
  useQuery({ queryKey: orgKeys.managers, queryFn: () => api.get<OrgManagersDto>("/org/managers") });

/** A professional's own organization invitations and memberships. */
export const useMyOrgMemberships = (enabled = true) =>
  useQuery({
    queryKey: orgKeys.mine,
    queryFn: () => api.get<ProOrgMembershipDto[]>("/pro/organizations"),
    enabled,
  });

export const useOrgCalendar = () =>
  useQuery({ queryKey: orgKeys.calendar, queryFn: () => api.get<OrgCalendarDto>("/org/calendar") });
export const useOrgFees = () =>
  useQuery({ queryKey: orgKeys.fees, queryFn: () => api.get<OrgFeeDto[]>("/org/fees") });
export const useOrgBookings = (scope: "upcoming" | "past") =>
  useQuery({
    queryKey: orgKeys.bookings(scope),
    queryFn: () => api.get<OrgBookingDto[]>("/org/bookings", { scope }),
    refetchInterval: scope === "upcoming" ? 60_000 : false,
  });
export const useOrgLive = () =>
  useQuery({ queryKey: orgKeys.live, queryFn: () => api.get<OrgLiveDto>("/org/live") });

/** "Mon 09:00–12:00 · Tue …" for a member's shifts */
export function useShiftSummary() {
  const { t } = useTranslation();
  const days = t("pro.weekdays", { returnObjects: true }) as unknown as string[];
  return (shifts: OrgShiftDto[]) =>
    [...shifts]
      .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime))
      .map((s) => `${days[s.weekday] ?? ""} ${s.startTime}–${s.endTime}`)
      .join(" · ");
}
