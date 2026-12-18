import type { OrgAreaDto, OrgManagersDto, OrgMemberDto, ProOrgMembershipDto } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const orgKeys = {
  area: ["org-area"] as const,
  members: ["org-members"] as const,
  managers: ["org-managers"] as const,
  mine: ["pro-org-memberships"] as const,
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
