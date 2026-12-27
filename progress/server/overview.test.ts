import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { promisify } from "node:util";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { parseWorkspaceId } from "../shared/workspace.ts";
import { GivenAnswers } from "./answers.ts";
import { runCli } from "./cli.ts";
import { handleGetOverview } from "./dashboard.ts";

process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_NOSYSTEM = "1";
const HOME = await realpath(await mkdtemp(join(tmpdir(), "progress-overview-home-")));
process.env.HOME = HOME;
test.after(() => rm(HOME, { recursive: true, force: true }));
delete process.env.PASEO_WORKSPACE_ID;

const A = "wks_00000000000000aa";
const B = "wks_00000000000000bb";
const C = "wks_00000000000000cc";
const D = "wks_00000000000000dd";
const T0 = Date.parse("2026-12-27T12:00:00.000Z");
const context = { paseo: {} as PluginHandlerContext["paseo"] };

async function makeRepo(t: TestContext) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "progress-overview-repo-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await promisify(execFile)("git", ["init", "-q"], { cwd: directory });
  return {
    directory,
    async run(workspace: string, ...argv: string[]) {
      const output: string[] = [];
      const code = await runCli(argv, {
        cwd: directory,
        now: () => new Date(T0),
        out: (line) => output.push(line),
        workspace: parseWorkspaceId(workspace),
        agentId: `agent-${workspace}`,
      });
      assert.equal(code, 0, output.join("\n"));
    },
  };
}

test("handleGetOverview batches workspaces, returns only open questions and stuck items, and skips unchanged polls", async (t) => {
  const repo1 = await makeRepo(t);
  const repo2 = await makeRepo(t);
  const emptyRepo = await makeRepo(t);

  // Workspace A in repo1: 1 open question
  await repo1.run(A, "start", "Auth feature");
  await repo1.run(A, "question", "ask", "Token format", "JWT or opaque?", "--option", "A=JWT", "--option", "B=Opaque", "--recommend", "A");

  // Workspace B in repo1 (same folder!): 1 blocked ticket, no questions
  await repo1.run(B, "start", "Billing");
  await repo1.run(B, "ticket", "add", "Ticket 01: Stripe webhook", "--status", "blocked");

  // Workspace C in repo2: run with only working ticket, no questions or stuck -> omitted
  await repo2.run(C, "start", "Cleanup");
  await repo2.run(C, "ticket", "add", "Ticket 01: Lint", "--status", "working");

  const targets = [
    { workspaceId: A, workspaceDirectory: repo1.directory },
    { workspaceId: A, workspaceDirectory: repo1.directory }, // duplicate ignored
    { workspaceId: B, workspaceDirectory: repo1.directory },
    { workspaceId: C, workspaceDirectory: repo2.directory },
    { workspaceId: D, workspaceDirectory: emptyRepo.directory }, // unconfigured -> omitted
  ];

  const first = await handleGetOverview({ workspaces: targets }, context);
  assert.ok("workspaces" in first);
  assert.equal(first.totalQuestions, 1);
  assert.equal(first.totalStuck, 1);
  assert.deepEqual(
    first.workspaces.map((w) => ({ id: w.workspaceId, run: w.runTitle, q: w.questions.length, s: w.stuck.length })),
    [
      { id: A, run: "Auth feature", q: 1, s: 0 },
      { id: B, run: "Billing", q: 0, s: 1 },
    ],
  );
  assert.equal(first.workspaces[0].root, repo1.directory);

  // Unchanged poll returns only { unchanged: true, version }
  const second = await handleGetOverview({ workspaces: targets, since: first.version }, context);
  assert.deepEqual(second, { unchanged: true, version: first.version });

  // Answering the question changes version and removes workspace A from overview
  await repo1.run(A, "question", "answer", "Q1", "A");
  const third = await handleGetOverview({ workspaces: targets, since: first.version }, context);
  assert.ok("workspaces" in third);
  assert.equal(third.totalQuestions, 0);
  assert.equal(third.totalStuck, 1);
  assert.deepEqual(
    third.workspaces.map((w) => w.workspaceId),
    [B],
  );
  assert.notEqual(third.version, first.version);
});

test("handleGetOverview attaches given answers from GivenAnswers and bumps version", async (t) => {
  const repo = await makeRepo(t);
  await repo.run(A, "start", "Release");
  await repo.run(A, "question", "ask", "Ship now", "Ready to tag?", "--option", "A=Yes", "--option", "B=Wait", "--recommend", "A");

  const answers = new GivenAnswers(async () => "now", HOME);
  const targets = [{ workspaceId: A, workspaceDirectory: repo.directory }];

  const before = await handleGetOverview({ workspaces: targets }, context, answers);
  assert.ok("workspaces" in before);
  assert.equal(before.workspaces[0].questions[0].given, undefined);

  const mockPaseo = {
    agents: {
      ref: () => ({
        archivedAt: null,
        workspaceId: A,
        status: "idle",
        pendingPermissions: [],
        refresh: async () => true,
        send: async () => {},
      }),
    },
  } as unknown as PluginHandlerContext["paseo"];

  const sent = await answers.send(
    mockPaseo,
    { workspaceId: A, workspaceDirectory: repo.directory, questionId: "Q1", askedAt: before.workspaces[0].questions[0].askedAt },
    { choice: "A" },
  );
  assert.equal(sent, "sent");

  const after = await handleGetOverview({ workspaces: targets, since: before.version }, context, answers);
  assert.ok("workspaces" in after);
  assert.notEqual(after.version, before.version);
  assert.deepEqual(after.workspaces[0].questions[0].given, { answer: { choice: "A" }, state: "sent" });
});

test("handleGetOverview lists active non-background workspaces from Paseo when workspaces input is omitted", async (t) => {
  const repo1 = await makeRepo(t);
  const repo2 = await makeRepo(t);
  await repo1.run(A, "start", "Visible run");
  await repo1.run(A, "question", "ask", "Pick one", "A or B?", "--option", "A=Option A", "--option", "B=Option B", "--recommend", "A");
  await repo2.run(B, "start", "Hidden background run");
  await repo2.run(B, "question", "ask", "Background Q", "Ignored?", "--option", "A=Yes", "--recommend", "A");

  let pages = 0;
  const pagedContext = {
    paseo: {
      workspaces: {
        list: async (opts?: { page?: { cursor?: string; limit?: number } }) => {
          pages++;
          if (!opts?.page?.cursor) {
            return {
              entries: [{ id: A, workspaceDirectory: repo1.directory, projectRootPath: repo1.directory }],
              pageInfo: { hasMore: true, nextCursor: "page-2" },
            };
          }
          return {
            entries: [{ id: B, workspaceDirectory: repo2.directory, projectRootPath: repo2.directory, background: true }],
            pageInfo: { hasMore: false, nextCursor: null },
          };
        },
      },
    } as unknown as PluginHandlerContext["paseo"],
  };

  const result = await handleGetOverview({}, pagedContext);
  assert.equal(pages, 2);
  assert.ok("workspaces" in result);
  assert.equal(result.totalQuestions, 1);
  assert.deepEqual(
    result.workspaces.map((w) => w.workspaceId),
    [A],
  );
});
