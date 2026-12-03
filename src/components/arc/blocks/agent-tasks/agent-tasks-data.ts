/**
 * Types, sample content and the scripted runs that drive the Agent tasks preview.
 * Repositories, branches, pull request numbers and timings are sample content. Model names are the October 2026 lineup.
 */

/** Where a task is in its life. Queued, setting up and running count as running; ready waits for review. */
export type TaskStatus = "queued" | "setting-up" | "running" | "ready" | "failed" | "cancelled" | "merged";

export type ModelProvider = "anthropic" | "openai" | "google";

export interface AgentModel {
  /** API id, such as "claude-opus-5-5". */
  id: string;
  /** Full name for menus and assistive technology, such as "Claude Opus 5.5". */
  name: string;
  /** Short name for the chip and the task meta line, such as "Opus 5.5". */
  short: string;
  provider: ModelProvider;
}

export interface Repository {
  /** Owner and name, such as "arc-ui/web". */
  name: string;
  branches: string[];
  /** Branch picked when the repository is chosen. Defaults to the first branch. */
  defaultBranch?: string;
}

/** One line of the step log. */
export interface TaskStep {
  text: string;
  state: "done" | "active" | "failed" | "stopped";
  /** Seconds the step took, shown beside finished steps. */
  seconds?: number;
  /** A second line under a failed step, such as the failing assertion. */
  detail?: string;
}

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
  change?: "added" | "modified" | "deleted";
}

export interface TaskChecks {
  state: "passed" | "failed" | "running";
  /** Count of failing checks, used in the label when checks failed. */
  failed?: number;
}

export interface PullRequest {
  number: number;
  /** Link to the pull request. Without it the PR reads as text. */
  url?: string;
  state?: "open" | "merged";
}

export interface AgentTask {
  id: string;
  /** What the agent was asked to do, in one line. */
  title: string;
  repo: string;
  /** The branch the agent works on and pushes. */
  branch: string;
  /** The branch the run started from, such as "main". */
  baseBranch?: string;
  /** A model id from `models`. */
  model: string;
  status: TaskStatus;
  /** Epoch milliseconds when the run started; the card counts up from here while it runs. */
  startedAt: number;
  /** Epoch milliseconds when the run stopped, for the final duration. */
  finishedAt?: number;
  /** The live step while running, such as "Reading src/billing/invoice.ts". */
  step?: string;
  steps?: TaskStep[];
  /** Files the agent changed. The diff stat and file count are summed from these. */
  files?: ChangedFile[];
  checks?: TaskChecks;
  pullRequest?: PullRequest;
  /** Why a failed run stopped, in one short sentence. */
  error?: string;
}

export interface StartRequest { prompt: string; repo: string; branch: string; model: string }

export const sampleModels: AgentModel[] = [
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", short: "Opus 5.5", provider: "anthropic" },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", short: "Sonnet 5.5", provider: "anthropic" },
  { id: "claude-fable-5-1", name: "Claude Fable 5.1", short: "Fable 5.1", provider: "anthropic" },
  { id: "gpt-6-1-sol", name: "GPT-6.1 Sol", short: "GPT-6.1 Sol", provider: "openai" },
  { id: "gemini-4-argon", name: "Gemini 4 Argon", short: "Gemini 4 Argon", provider: "google" },
];

export const sampleRepositories: Repository[] = [
  { name: "arc-ui/web", branches: ["main", "release/2026-10", "next"], defaultBranch: "main" },
  { name: "arc-ui/api", branches: ["main", "staging"], defaultBranch: "main" },
  { name: "arc-ui/billing", branches: ["main", "stripe-migration"], defaultBranch: "main" },
  { name: "arc-ui/docs", branches: ["main"], defaultBranch: "main" },
];

/** Sample tasks, timed against `now` so the first render matches on the server and the client. */
export function sampleTasks(now: number): AgentTask[] {
  const ago = (seconds: number) => now - seconds * 1000;
  return [
    {
      id: "task-flaky-checkout",
      title: "Fix the flaky checkout test in CI",
      repo: "arc-ui/web",
      branch: "fix/flaky-checkout-test",
      model: "claude-opus-5-5",
      status: "running",
      startedAt: ago(112),
      step: "Reading src/checkout/payment.test.ts",
      steps: [
        { text: "Cloned arc-ui/web at main", state: "done", seconds: 4 },
        { text: "Installed dependencies with pnpm", state: "done", seconds: 38 },
        { text: "Searched for waitForPayment", state: "done", seconds: 2 },
        { text: "Read src/checkout/payment.ts", state: "done", seconds: 6 },
        { text: "Reading src/checkout/payment.test.ts", state: "active" },
      ],
    },
    {
      id: "task-rate-limit",
      title: "Add rate limiting to the public API",
      repo: "arc-ui/api",
      branch: "feat/api-rate-limit",
      model: "claude-sonnet-5-5",
      status: "ready",
      startedAt: ago(2460),
      finishedAt: ago(2060),
      steps: [
        { text: "Cloned arc-ui/api at main", state: "done", seconds: 3 },
        { text: "Installed dependencies with pnpm", state: "done", seconds: 41 },
        { text: "Read src/server.ts and src/middleware", state: "done", seconds: 9 },
        { text: "Added a sliding window limiter keyed by API key", state: "done", seconds: 132 },
        { text: "Wrote 12 tests for limits and headers", state: "done", seconds: 96 },
        { text: "Ran pnpm test, 148 passed", state: "done", seconds: 64 },
        { text: "Ran pnpm lint and typecheck", state: "done", seconds: 55 },
      ],
      files: [
        { path: "src/middleware/rate-limit.ts", additions: 68, deletions: 0, change: "added" },
        { path: "src/middleware/rate-limit.test.ts", additions: 31, deletions: 0, change: "added" },
        { path: "src/server.ts", additions: 6, deletions: 2, change: "modified" },
        { path: "src/config/limits.ts", additions: 11, deletions: 0, change: "added" },
        { path: "src/routes/public/index.ts", additions: 4, deletions: 9, change: "modified" },
        { path: "src/lib/redis.ts", additions: 3, deletions: 7, change: "modified" },
        { path: "docs/api/rate-limits.md", additions: 2, deletions: 0, change: "modified" },
      ],
      checks: { state: "passed" },
    },
    {
      id: "task-zod-upgrade",
      title: "Upgrade zod to v4 and fix the schema types",
      repo: "arc-ui/web",
      branch: "chore/zod-v4",
      model: "gpt-6-1-sol",
      status: "ready",
      startedAt: ago(9100),
      finishedAt: ago(8240),
      steps: [
        { text: "Cloned arc-ui/web at main", state: "done", seconds: 4 },
        { text: "Installed dependencies with pnpm", state: "done", seconds: 39 },
        { text: "Bumped zod from 3.25 to 4.1", state: "done", seconds: 12 },
        { text: "Fixed 31 type errors across 19 schemas", state: "done", seconds: 488 },
        { text: "Ran pnpm test, 412 passed", state: "done", seconds: 211 },
        { text: "Ran pnpm typecheck", state: "done", seconds: 106 },
      ],
      files: [
        { path: "package.json", additions: 1, deletions: 1, change: "modified" },
        { path: "pnpm-lock.yaml", additions: 18, deletions: 22, change: "modified" },
        { path: "src/schemas/checkout.ts", additions: 46, deletions: 51, change: "modified" },
        { path: "src/schemas/account.ts", additions: 38, deletions: 40, change: "modified" },
        { path: "src/schemas/invoice.ts", additions: 29, deletions: 33, change: "modified" },
        { path: "src/lib/forms/resolver.ts", additions: 22, deletions: 17, change: "modified" },
        { path: "src/schemas/errors.ts", additions: 64, deletions: 0, change: "added" },
        { path: "src/schemas/legacy-messages.ts", additions: 0, deletions: 58, change: "deleted" },
      ],
      checks: { state: "passed" },
      pullRequest: { number: 479, state: "open" },
    },
    {
      id: "task-webhook-retry",
      title: "Retry failed webhook deliveries with backoff",
      repo: "arc-ui/billing",
      branch: "feat/webhook-backoff",
      model: "gemini-4-argon",
      status: "failed",
      startedAt: ago(14800),
      finishedAt: ago(14390),
      error: "2 of 148 tests failed in packages/webhooks",
      steps: [
        { text: "Cloned arc-ui/billing at main", state: "done", seconds: 3 },
        { text: "Installed dependencies with pnpm", state: "done", seconds: 44 },
        { text: "Added exponential backoff to the delivery queue", state: "done", seconds: 174 },
        { text: "Ran pnpm test", state: "failed", seconds: 188, detail: "sender.test.ts: retries a 503 within 30 seconds timed out after 5000 ms" },
      ],
      files: [
        { path: "packages/webhooks/src/sender.ts", additions: 52, deletions: 14, change: "modified" },
        { path: "packages/webhooks/src/backoff.ts", additions: 27, deletions: 0, change: "added" },
      ],
      checks: { state: "failed", failed: 2 },
    },
    {
      id: "task-invoices-v1",
      title: "Remove the deprecated invoices v1 endpoint",
      repo: "arc-ui/api",
      branch: "chore/remove-invoices-v1",
      model: "claude-opus-5-5",
      status: "merged",
      startedAt: ago(178000),
      finishedAt: ago(177460),
      steps: [
        { text: "Cloned arc-ui/api at main", state: "done", seconds: 3 },
        { text: "Installed dependencies with pnpm", state: "done", seconds: 40 },
        { text: "Found 6 callers of /v1/invoices", state: "done", seconds: 18 },
        { text: "Removed the route, handlers and fixtures", state: "done", seconds: 241 },
        { text: "Ran pnpm test, 139 passed", state: "done", seconds: 72 },
      ],
      files: [
        { path: "src/routes/v1/invoices.ts", additions: 0, deletions: 318, change: "deleted" },
        { path: "src/routes/v1/invoices.test.ts", additions: 0, deletions: 204, change: "deleted" },
        { path: "src/routes/index.ts", additions: 2, deletions: 9, change: "modified" },
        { path: "test/fixtures/invoices-v1.json", additions: 0, deletions: 96, change: "deleted" },
        { path: "docs/api/changelog.md", additions: 10, deletions: 0, change: "modified" },
      ],
      checks: { state: "passed" },
      pullRequest: { number: 476, state: "merged" },
    },
  ];
}

/* ---------------------------------------------------------------------------------------------------------------
 * Scripted runs for the preview. Each run sets up, then works through steps; the live line is what the card shimmers.
 * ------------------------------------------------------------------------------------------------------------- */

export interface ScriptStep { live: string; done: string }
export interface RunScript { steps: ScriptStep[]; files: ChangedFile[] }

const scripts: { match: RegExp; script: (repo: string) => RunScript }[] = [
  {
    match: /rate[- ]?limit|throttl|\blimits?\b/i,
    script: () => ({
      steps: [
        { live: "Reading src/server.ts", done: "Read src/server.ts" },
        { live: "Reading src/middleware/auth.ts", done: "Read src/middleware/auth.ts" },
        { live: "Writing src/middleware/rate-limit.ts", done: "Added a sliding window limiter" },
        { live: "Writing tests for limit headers", done: "Wrote 9 tests for limits and headers" },
        { live: "Running tests", done: "Ran pnpm test, all passed" },
      ],
      files: [
        { path: "src/middleware/rate-limit.ts", additions: 61, deletions: 0, change: "added" },
        { path: "src/middleware/rate-limit.test.ts", additions: 44, deletions: 0, change: "added" },
        { path: "src/server.ts", additions: 5, deletions: 1, change: "modified" },
      ],
    }),
  },
  {
    match: /webhook|\bretr(y|ies)\b|backoff/i,
    script: () => ({
      steps: [
        { live: "Reading packages/webhooks/src/sender.ts", done: "Read packages/webhooks/src/sender.ts" },
        { live: "Reading packages/webhooks/src/sender.test.ts", done: "Read the failing test" },
        { live: "Using fake timers in the retry test", done: "Switched the retry test to fake timers" },
        { live: "Running tests", done: "Ran pnpm test, 148 passed" },
      ],
      files: [
        { path: "packages/webhooks/src/sender.ts", additions: 52, deletions: 14, change: "modified" },
        { path: "packages/webhooks/src/backoff.ts", additions: 27, deletions: 0, change: "added" },
        { path: "packages/webhooks/src/sender.test.ts", additions: 9, deletions: 6, change: "modified" },
      ],
    }),
  },
  {
    match: /flaky|failing test|\bci\b/i,
    script: () => ({
      steps: [
        { live: "Searching for waitForPayment", done: "Searched for waitForPayment" },
        { live: "Reading src/checkout/payment.ts", done: "Read src/checkout/payment.ts" },
        { live: "Reading src/checkout/payment.test.ts", done: "Read src/checkout/payment.test.ts" },
        { live: "Replacing the fixed timeout with a polled assertion", done: "Replaced the fixed timeout with a polled assertion" },
        { live: "Running tests 20 times in a row", done: "Ran the checkout tests 20 times, all passed" },
        { live: "Running lint and typecheck", done: "Ran pnpm lint and typecheck" },
      ],
      files: [
        { path: "src/checkout/payment.test.ts", additions: 14, deletions: 9, change: "modified" },
        { path: "src/test/wait-for.ts", additions: 19, deletions: 0, change: "added" },
        { path: "vitest.config.ts", additions: 1, deletions: 1, change: "modified" },
      ],
    }),
  },
  {
    match: /upgrade|bump|update|dependenc|version/i,
    script: () => ({
      steps: [
        { live: "Reading package.json", done: "Read package.json" },
        { live: "Updating pnpm-lock.yaml", done: "Updated the lockfile" },
        { live: "Running typecheck", done: "Ran pnpm typecheck, 7 errors" },
        { live: "Fixing type errors in src/lib", done: "Fixed 7 type errors in src/lib" },
        { live: "Running tests", done: "Ran pnpm test, all passed" },
      ],
      files: [
        { path: "package.json", additions: 2, deletions: 2, change: "modified" },
        { path: "pnpm-lock.yaml", additions: 26, deletions: 31, change: "modified" },
        { path: "src/lib/client.ts", additions: 12, deletions: 15, change: "modified" },
        { path: "src/lib/errors.ts", additions: 8, deletions: 4, change: "modified" },
      ],
    }),
  },
];

const fallback = (): RunScript => ({
  steps: [
    { live: "Reading the repository layout", done: "Read the repository layout" },
    { live: "Reading src/billing/invoice.ts", done: "Read src/billing/invoice.ts" },
    { live: "Editing src/billing/invoice.ts", done: "Edited src/billing/invoice.ts" },
    { live: "Running tests", done: "Ran pnpm test, all passed" },
    { live: "Running lint and typecheck", done: "Ran pnpm lint and typecheck" },
  ],
  files: [
    { path: "src/billing/invoice.ts", additions: 34, deletions: 11, change: "modified" },
    { path: "src/billing/invoice.test.ts", additions: 22, deletions: 3, change: "modified" },
  ],
});

/** Picks a plausible run for a prompt, so the preview reads like the task that was asked for. */
export function scriptFor(prompt: string, repo: string): RunScript {
  return (scripts.find(entry => entry.match.test(prompt))?.script ?? fallback)(repo);
}
