import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { clientHarness } from "../../test-support/client-harness.mjs";

const directory = fileURLToPath(new URL("..", import.meta.url));
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("overviewQueryOptions skips empty workspace lists, keeps cached object on unchanged, and strips legacy overdue stuck items", async () => {
  const h = clientHarness(directory);
  const { overviewQueryOptions, OVERVIEW_POLL_MS } = h.load("client/overview-query.ts");

  const empty = overviewQueryOptions(async () => ({ workspaces: [], totalQuestions: 0, totalStuck: 0, version: "v0" }), "h1", []);
  assert.equal(empty.enabled, false);

  let seenSince: string | undefined;
  let call = 0;
  const fetchOverview = async (input: { since?: string }) => {
    call++;
    seenSince = input.since;
    if (call === 1) {
      return {
        workspaces: [
          {
            workspaceId: "w1",
            workspaceDirectory: "/w1",
            root: "/w1",
            runTitle: "Run 1",
            finished: false,
            questions: [],
            stuck: [{ kind: "overdue", key: "o1" }, { kind: "blocked", key: "b1", ticketId: "T01", title: "Blocked", since: "2026-12-27T10:00:00Z" }],
            updatedAt: "2026-12-27T10:00:00Z",
          },
          {
            workspaceId: "w2",
            workspaceDirectory: "/w2",
            root: "/w2",
            runTitle: "Run 2",
            finished: false,
            questions: [],
            stuck: [{ kind: "overdue", key: "o2" }],
            updatedAt: "2026-12-27T10:00:00Z",
          },
        ],
        totalQuestions: 0,
        totalStuck: 3,
        version: "v1",
      };
    }
    return { unchanged: true, version: "v1" };
  };

  let cached: any;
  const options = overviewQueryOptions(fetchOverview, "h1", ["w1", "w2"], () => cached, true);
  assert.equal(options.enabled, true);
  assert.equal(options.refetchInterval, OVERVIEW_POLL_MS);

  cached = await options.queryFn();
  assert.equal(seenSince, undefined);
  assert.equal(cached.totalStuck, 1);
  assert.deepEqual(
    plain(cached.workspaces.map((w: any) => ({ id: w.workspaceId, stuck: w.stuck.map((s: any) => s.kind) }))),
    [{ id: "w1", stuck: ["blocked"] }],
    "legacy overdue items are dropped and overdue-only workspaces are omitted",
  );

  const second = await options.queryFn();
  assert.equal(seenSince, "v1");
  assert.equal(second, cached, "unchanged response keeps the exact cached reference");

  const paused = overviewQueryOptions(fetchOverview, "h1", ["w1"], () => cached, false);
  assert.equal(paused.enabled, false, "polling pauses when app is in background");
});

test("sortOverviewWorkspaces puts stopped questions before waiting questions before stuck-only and answered questions", () => {
  const { sortOverviewWorkspaces } = clientHarness(directory).load("client/overview-query.ts");
  const sorted = sortOverviewWorkspaces([
    {
      workspaceId: "stuck-only",
      workspaceDirectory: "/s",
      root: "/s",
      runTitle: null,
      finished: false,
      questions: [],
      stuck: [{ kind: "blocked", key: "b1", ticketId: "T01", title: "Stuck", since: "2026-12-27T11:00:00Z" }],
      updatedAt: "2026-12-27T11:00:00Z",
    },
    {
      workspaceId: "given-only",
      workspaceDirectory: "/g",
      root: "/g",
      runTitle: null,
      finished: false,
      questions: [{ id: "Q1", state: "waiting", askedAt: "2026-12-27T09:00:00Z", given: { answer: { choice: "A" }, state: "sent" } }],
      stuck: [],
      updatedAt: "2026-12-27T09:00:00Z",
    },
    {
      workspaceId: "waiting-new",
      workspaceDirectory: "/wn",
      root: "/wn",
      runTitle: null,
      finished: false,
      questions: [{ id: "Q1", state: "waiting", askedAt: "2026-12-27T10:30:00Z" }],
      stuck: [],
      updatedAt: "2026-12-27T10:30:00Z",
    },
    {
      workspaceId: "waiting-old",
      workspaceDirectory: "/wo",
      root: "/wo",
      runTitle: null,
      finished: false,
      questions: [{ id: "Q1", state: "waiting", askedAt: "2026-12-27T08:00:00Z" }],
      stuck: [],
      updatedAt: "2026-12-27T08:00:00Z",
    },
    {
      workspaceId: "stopped-agent",
      workspaceDirectory: "/st",
      root: "/st",
      runTitle: null,
      finished: false,
      questions: [{ id: "Q1", state: "stopped", askedAt: "2026-12-27T11:30:00Z" }],
      stuck: [],
      updatedAt: "2026-12-27T11:30:00Z",
    },
  ]);

  assert.deepEqual(
    plain(sorted.map((w: any) => w.workspaceId)),
    ["stopped-agent", "waiting-old", "waiting-new", "stuck-only", "given-only"],
  );
});
