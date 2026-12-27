import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { createHash } from "node:crypto";
import { hasTicketsAndAllSettled, type Dashboard, workingAgentIds } from "../shared/dashboard.ts";
import type { AttentionResult, DashboardResult, OverviewResult, RunState, WorkspaceOverview } from "../shared/rpc.ts";
import { type GivenAnswers, withAnswers } from "./answers.ts";
import { readProgress } from "./progress-file.ts";
import { findRoot, panelDashboardAt } from "./paths.ts";
import { historyFolder, inGitRepo, listFolders, setHistoryFolder } from "./store.ts";

const versions = new WeakMap<Dashboard, { key: string; version: string }>();

// The panel polls with the version it already has; when nothing it shows has
// changed, the reply is just "unchanged" instead of the whole dashboard again.
export async function handleGetDashboard(
  input: { workspaceId: string; workspaceDirectory: string; since?: string },
  _context: PluginHandlerContext,
  answers?: GivenAnswers,
): Promise<DashboardResult | { unchanged: true; version: string }> {
  const at = panelDashboardAt(input);
  const { file, ...result } = await readProgress(at);
  const savedTo = await historyFolder(at.root);
  const inRepo = await inGitRepo(at.root);
  const answered = withAnswers(result.dashboard, at, answers);
  const key = JSON.stringify([file, savedTo, inRepo, answered.key]);
  let cached = versions.get(result.dashboard);
  if (!cached || cached.key !== key) {
    cached = {
      key,
      version: createHash("sha1")
        .update(JSON.stringify(result) + key)
        .digest("base64url"),
    };
    versions.set(result.dashboard, cached);
  }
  const { version } = cached;
  return input.since === version ? { unchanged: true, version } : { ...result, dashboard: answered.dashboard, file, savedTo, inRepo, root: at.root, version };
}

// Just what a message-box pill needs, so polling every workspace stays small.
export async function handleGetAttention(input: { workspaceId: string; workspaceDirectory: string }, _context: PluginHandlerContext): Promise<AttentionResult> {
  const { configured, dashboard } = await readProgress(panelDashboardAt(input));
  return {
    configured,
    questions: dashboard.questions.open.length,
    stuck: dashboard.stuck.length,
    run: runState(dashboard),
    agents: workingAgentIds(dashboard.tickets),
  };
}

type WorkspaceTarget = { workspaceId: string; workspaceDirectory: string };

async function listActiveWorkspaces(paseo: PluginHandlerContext["paseo"]): Promise<WorkspaceTarget[]> {
  const targets: WorkspaceTarget[] = [];
  let cursor: string | undefined;
  while (true) {
    const page = await paseo.workspaces.list({ page: { limit: 100, ...(cursor ? { cursor } : {}) } });
    for (const workspace of page.entries) {
      if ((workspace as { background?: boolean }).background) continue;
      const directory = workspace.workspaceDirectory ?? workspace.projectRootPath;
      if (!directory) continue;
      targets.push({ workspaceId: workspace.id, workspaceDirectory: directory });
    }
    if (!page.pageInfo.hasMore || !page.pageInfo.nextCursor) break;
    cursor = page.pageInfo.nextCursor;
  }
  return targets;
}

// One batched read across every active workspace on the host (or the caller's
// list), returning only those with open questions or stuck items.
export async function handleGetOverview(
  input: { workspaces?: WorkspaceTarget[]; since?: string },
  context: PluginHandlerContext,
  answers?: GivenAnswers,
): Promise<OverviewResult | { unchanged: true; version: string }> {
  const targets = input.workspaces ?? (await listActiveWorkspaces(context.paseo));
  const seen = new Set<string>();
  const workspaces: WorkspaceOverview[] = [];
  let totalQuestions = 0;
  let totalStuck = 0;
  for (const target of targets) {
    if (seen.has(target.workspaceId)) continue;
    seen.add(target.workspaceId);
    const at = panelDashboardAt(target);
    const { configured, dashboard } = await readProgress(at);
    if (!configured) continue;
    const answered = withAnswers(dashboard, at, answers);
    const questions = answered.dashboard.questions.open;
    const stuck = answered.dashboard.stuck;
    if (!questions.length && !stuck.length) continue;
    totalQuestions += questions.length;
    totalStuck += stuck.length;
    workspaces.push({
      workspaceId: target.workspaceId,
      workspaceDirectory: target.workspaceDirectory,
      root: at.root,
      runTitle: answered.dashboard.run?.title ?? null,
      finished: Boolean(answered.dashboard.run?.finished),
      questions,
      stuck,
      updatedAt: answered.dashboard.updatedAt,
    });
  }
  const version = createHash("sha1").update(JSON.stringify(workspaces)).digest("base64url");
  return input.since === version ? { unchanged: true, version } : { workspaces, totalQuestions, totalStuck, version };
}

function runState(dashboard: Dashboard): RunState {
  if (!dashboard.run || dashboard.run.finished) return "closed";
  return hasTicketsAndAllSettled(dashboard.tickets) ? "ticketsSettled" : "ticketsLeft";
}

export async function handleListFolders(input: { workspaceId: string; workspaceDirectory: string; folder: string }, _context: PluginHandlerContext) {
  return listFolders(findRoot(input.workspaceDirectory), input.folder);
}

// Runs only when the user picks a folder, or stops saving, in the panel.
export async function handleSetHistoryFolder(
  input: { workspaceId: string; workspaceDirectory: string; folder: string | null },
  _context: PluginHandlerContext,
) {
  return { savedTo: await setHistoryFolder(findRoot(input.workspaceDirectory), input.folder) };
}
