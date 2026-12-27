import { useRpc, useWorkspaces } from "@getpaseo/plugin/client";
import type { RpcOutput } from "@getpaseo/plugin";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { AppState, Platform } from "react-native";
import { getOverview, type OverviewResult, type WorkspaceOverview } from "../shared/rpc";

type FetchOverview = (input: { since?: string }) => Promise<RpcOutput<typeof getOverview>>;

export const OVERVIEW_POLL_MS = 5_000;
export const OVERVIEW_SCREEN_ID = "overview";

type PageVisibility = {
  visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
};

// Calls back with whether the app is in front, now and on every change.
export function watchForeground(onChange: (foreground: boolean) => void): () => void {
  if (Platform.OS === "web") {
    const doc = (globalThis as { document?: PageVisibility }).document;
    if (!doc) return () => {};
    const report = () => onChange(doc.visibilityState === "visible");
    doc.addEventListener("visibilitychange", report);
    report();
    return () => doc.removeEventListener("visibilitychange", report);
  }
  if (!AppState?.isAvailable) return () => {};
  const subscription = AppState.addEventListener("change", (state) => onChange(state === "active"));
  onChange(AppState.currentState === "active");
  return () => subscription.remove();
}

export function useForeground(): boolean {
  const [foreground, setForeground] = useState(true);
  useEffect(() => watchForeground(setForeground), []);
  return foreground;
}

// A host before 1.24.0 also calls a ticket stuck once it passes its estimate.
function withoutOverdue(result: OverviewResult): OverviewResult {
  let changed = false;
  const workspaces: WorkspaceOverview[] = [];
  let totalQuestions = 0;
  let totalStuck = 0;
  for (const entry of result.workspaces) {
    const stuck = entry.stuck.filter((item) => (item.kind as string) !== "overdue");
    if (stuck.length !== entry.stuck.length) changed = true;
    if (!entry.questions.length && !stuck.length) {
      changed = true;
      continue;
    }
    totalQuestions += entry.questions.length;
    totalStuck += stuck.length;
    workspaces.push(stuck.length === entry.stuck.length ? entry : { ...entry, stuck });
  }
  return changed ? { ...result, workspaces, totalQuestions, totalStuck } : result;
}

// Orders workspaces with waiting questions first (stopped agents highest), then
// stuck-only workspaces, then workspaces whose questions already have an answer out.
export function sortOverviewWorkspaces(entries: readonly WorkspaceOverview[]): WorkspaceOverview[] {
  const rank = (entry: WorkspaceOverview): number => {
    const unanswered = entry.questions.filter((q) => !q.given);
    if (unanswered.some((q) => q.state === "stopped")) return 0;
    if (unanswered.length > 0) return 1;
    if (entry.stuck.length > 0) return 2;
    if (entry.questions.length > 0) return 3;
    return 4;
  };
  const earliestOpen = (entry: WorkspaceOverview): string =>
    entry.questions.reduce((best, q) => (!best || q.askedAt < best ? q.askedAt : best), "");
  return [...entries].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    const qa = earliestOpen(a);
    const qb = earliestOpen(b);
    if (qa && qb && qa !== qb) return qa.localeCompare(qb);
    if ((a.updatedAt ?? "") !== (b.updatedAt ?? "")) return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
    return a.workspaceId.localeCompare(b.workspaceId);
  });
}

export function overviewQueryOptions(
  fetchOverview: FetchOverview,
  hostId: string,
  workspaceIds: readonly string[],
  previous?: () => OverviewResult | undefined,
  enabled = true,
) {
  const key = [...workspaceIds].sort().join("\n");
  return {
    queryKey: ["progress", "overview", hostId, key] as const,
    queryFn: async (): Promise<OverviewResult> => {
      const last = previous?.();
      const result = await fetchOverview(last ? { since: last.version } : {});
      return "unchanged" in result && last ? last : withoutOverdue(result as OverviewResult);
    },
    enabled: workspaceIds.length > 0 && enabled,
    staleTime: OVERVIEW_POLL_MS,
    refetchInterval: OVERVIEW_POLL_MS,
  };
}

export function useOverview(hostId: string) {
  const refs = useWorkspaces({ hosts: [hostId], where: (workspace) => !workspace.background });
  const workspaceIds = useMemo(() => refs.map((ref) => ref.id), [refs]);
  const foreground = useForeground();
  const fetchOverview = useRpc(getOverview);
  const queryClient = useQueryClient();
  const options = useMemo(() => {
    const built = overviewQueryOptions(
      fetchOverview,
      hostId,
      workspaceIds,
      () => queryClient.getQueryData<OverviewResult>(built.queryKey),
      foreground,
    );
    return built;
  }, [fetchOverview, hostId, workspaceIds, queryClient, foreground]);
  const query = useQuery(options);
  return { query, workspaceCount: workspaceIds.length };
}
