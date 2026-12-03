import type { OnboardingInput, ProfessionalStatus, ProfessionalType, SessionType } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";

export interface ProMe {
  id: string;
  slug: string;
  status: ProfessionalStatus;
  rejectionReason: string | null;
  pendingChanges: Record<string, unknown> | null;
  onboardingStep: number;
  personal: { fullName: string; title: string | null; gender: "FEMALE" | "MALE"; city: string; phone: string | null };
  email: string | null;
  professionalType: ProfessionalType;
  qualifications: { degree: string; institution: string; year: number }[];
  license: { number: string; issuedBy: string; expiresAt?: string } | null;
  specializations: string[];
  languages: string[];
  yearsExperience: number;
  bio: string | null;
  photoUrl: string | null;
  fees: { sessionType: SessionType; durationMinutes: number; priceEtb: number; priceUsd: number }[];
  sessionTypes: SessionType[];
  weeklyHours: { weekday: number; startTime: string; endTime: string }[];
  freeFollowUpDays: number;
  allowContactUnlock: boolean;
  acceptsAbroad: boolean;
  instantBooking: boolean;
  clinicAddress: string | null;
  clinicPhone: string | null;
  documents: { id: string; kind: string; fileName: string; createdAt: string }[];
  completeness: { percent: number; missing: string[] };
  twoFactorEnabled: boolean;
}

export const useProMe = () => useQuery({ queryKey: ["pro-me"], queryFn: () => api.get<ProMe>("/pro/me") });

export const saveSection = (data: OnboardingInput, step?: number) => api.put<{ needsReview: boolean }>("/pro/onboarding", { data, step });
