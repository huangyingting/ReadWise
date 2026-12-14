/** Hooks for the learner profile, placement, reminders, classes, and account removal. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { endpoints, type ProfileBody, type ReminderPreferenceBody } from "@readwise/contracts";
import { useApi } from "@/auth/AuthProvider";
import { queryKeys } from "./queries";

export function useSaveProfile(mode: "onboarding" | "update") {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ProfileBody) =>
      api.call(mode === "onboarding" ? endpoints.completeOnboarding : endpoints.updateProfile, { body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      void queryClient.invalidateQueries({ queryKey: queryKeys.today });
      void queryClient.invalidateQueries({ queryKey: ["feed"] });
    },
  });
}

export function usePlacementPassage(seedLevel: "A2" | "B1" | "B2") {
  const api = useApi();
  return useQuery({
    queryKey: queryKeys.placement(seedLevel),
    queryFn: () => api.call(endpoints.getPlacementPassage, { query: { seedLevel } }),
    staleTime: Infinity,
  });
}

export function useSubmitPlacement() {
  const api = useApi();
  return useMutation({
    mutationFn: (body: {
      articleId: string;
      correctCount: number;
      totalCount: number;
      lookupCount: number;
      seedLevel: "A2" | "B1" | "B2";
      skipped?: boolean;
    }) => api.call(endpoints.submitPlacement, { body }),
  });
}

export function useReminderPreference() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.reminders, queryFn: () => api.call(endpoints.getReminderPreference, {}) });
}

export function useUpdateReminderPreference() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ReminderPreferenceBody) => api.call(endpoints.updateReminderPreference, { body }),
    onSuccess: (result) => queryClient.setQueryData(queryKeys.reminders, result),
  });
}

export function useMyAssignments() {
  const api = useApi();
  return useQuery({ queryKey: queryKeys.assignments, queryFn: () => api.call(endpoints.listMyAssignments, {}) });
}

export function useMarkAssignment() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: "COMPLETED" | "IN_PROGRESS" }) =>
      api.call(endpoints.recordCompletion, { params: { id }, body: { status } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.assignments }),
  });
}

export function useDeleteAccount() {
  const api = useApi();
  return useMutation({ mutationFn: () => api.call(endpoints.deleteAccount, {}) });
}
