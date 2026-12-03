import type { NotificationDto } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../auth/auth-context";
import { api } from "../../lib/api";

export function useNotifications() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<{ items: NotificationDto[]; unread: number }>("/notifications"),
    enabled: !!user,
    refetchInterval: 60_000,
  });
}

export function useUnreadCount(): number {
  return useNotifications().data?.unread ?? 0;
}
