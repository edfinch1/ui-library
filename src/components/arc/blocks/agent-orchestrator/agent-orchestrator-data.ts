/**
 * Types and sample content for the agent orchestrator.
 * The sample run is a simulation: a lead agent compares a pricing page with four fictional competitors.
 * Company names, prices and pages are sample content. Model prices for non Anthropic models are illustrative.
 */

/** Built in tool kinds. Each one gets its own icon and verb; any other string shows a generic tool icon. */
export type OrchestratorToolKind = "search" | "fetch" | "read" | "write";

/** One subtask in the lead agent's plan. Each subtask runs on one worker lane. */
export interface OrchestratorSubtask {
  id: string;
  /** Short heading shown on the lane, such as "Notewise seat pricing". */
  title: string;
  /** The instruction the lead wrote, shown in the plan. Falls back to `title`. */
  instruction?: string;
  /** The worker that runs it. Defaults to the worker at the same position. */
  workerId?: string;
}

/** Everything the run hook can report. Yield these in order; the component handles timing, motion and totals. */
export type OrchestratorEvent =
  /** The lead adds a subtask to the plan. Subtasks appear one by one. */
  | { type: "plan"; subtask: OrchestratorSubtask }
  /** The lead sends a subtask to its worker. A pulse travels down the connector. */
  | { type: "dispatch"; subtaskId: string }
  /** A worker starts a tool call. */
  | { type: "tool"; subtaskId: string; tool: OrchestratorToolKind | (string & {}); target?: string }
  /** The current tool call finished. `detail` is a short result, such as "6 results". */
  | { type: "toolResult"; subtaskId: string; detail?: string }
  /** Streamed worker output. `newLine` starts a fresh line instead of appending. */
  | { type: "output"; subtaskId: string; delta: string; newLine?: boolean }
  /** Token and cost increments. Leave out `subtaskId` for the lead agent's own usage. */
  | { type: "usage"; subtaskId?: string; tokens: number; cost: number }
  /** A worker hit an error. With `retryInMs` the lane counts down to a retry. */
  | { type: "error"; subtaskId: string; message: string; retryInMs?: number }
  /** A worker retries after an error. */
  | { type: "retry"; subtaskId: string; attempt: number }
  /** A worker returned its result. A pulse travels back to the lead. */
  | { type: "result"; subtaskId: string; text?: string }
  /** A worker gave up. The lead still synthesizes from the lanes that returned. */
  | { type: "fail"; subtaskId: string; message: string }
  /** Streamed text of the lead agent's synthesized summary. */
  | { type: "summary"; delta: string }
  /** The run is complete. */
  | { type: "done" };

/* ---------------------------------------------------------------------------------------------------------------
 * Sample content
 * ------------------------------------------------------------------------------------------------------------- */

export const sampleGoal = "Compare our pricing page with four competitors and suggest changes";

export const samplePlan: OrchestratorSubtask[] = [
  { id: "notewise", title: "Notewise seat pricing", instruction: "Compare Notewise seat pricing and limits with our Team plan", workerId: "sonnet" },
  { id: "paperlane", title: "Paperlane free tier", instruction: "Check what the Paperlane free tier includes and caps", workerId: "haiku" },
  { id: "quillstack", title: "Quillstack discounts", instruction: "Find the Quillstack annual discount and trial terms", workerId: "flash" },
  { id: "driftboard", title: "Driftboard add-ons", instruction: "Map the Driftboard business tier and its paid add-ons", workerId: "luna" },
];

/** Per million tokens. Anthropic prices are list prices; the others are illustrative sample values. */
export const samplePrices: Record<string, { input: number; output: number }> = {
  opus: { input: 4, output: 20 },
  sonnet: { input: 2, output: 10 },
  haiku: { input: .1, output: .5 },
  flash: { input: .3, output: 2.5 },
  luna: { input: .4, output: 2 },
};

export interface ScriptStep {
  tool: OrchestratorToolKind;
  target?: string;
  /** Milliseconds the tool call takes. */
  ms: number;
  /** The line the worker streams while this step runs. */
  output: string;
  /** Short result for the transcript. */
  detail?: string;
  input: number;
  outputTokens: number;
  /** The first attempt fails with this message, then the step is retried. */
  failsWith?: string;
}

export interface LaneScript {
  steps: ScriptStep[];
  result: string;
}

export const sampleScripts: Record<string, LaneScript> = {
  notewise: {
    steps: [
      { tool: "search", target: "notewise pricing per seat 2026", ms: 1500, output: "The pricing page and a September changelog post are the top results", detail: "6 results", input: 3200, outputTokens: 240 },
      { tool: "fetch", target: "notewise.io/pricing", ms: 2300, output: "Team is $10 per seat on yearly billing and includes unlimited guests", detail: "Read 3,140 words", input: 14800, outputTokens: 420 },
      { tool: "read", target: "docs/pricing.md", ms: 1600, output: "Our Team plan is $12 per seat and caps guests at 5 per workspace", detail: "Read 212 lines", input: 8600, outputTokens: 310 },
      { tool: "write", ms: 1900, output: "Notewise undercuts our Team plan by $2 per seat and adds unlimited guests", input: 2400, outputTokens: 1180 },
    ],
    result: "Notewise undercuts our Team plan by $2 per seat and adds unlimited guests.",
  },
  paperlane: {
    steps: [
      { tool: "fetch", target: "paperlane.com/pricing", ms: 1900, output: "The free plan allows 5 members, 2 GB of storage and 30 days of history", detail: "Read 2,260 words", input: 9600, outputTokens: 260 },
      { tool: "search", target: "paperlane free plan limits", ms: 1500, output: "A help article confirms the free plan has no guest seats", detail: "4 results", input: 3100, outputTokens: 180 },
      { tool: "read", target: "docs/pricing.md", ms: 1300, output: "Our free plan stops at 3 members and 1 GB of storage", detail: "Read 212 lines", input: 4300, outputTokens: 150 },
      { tool: "write", ms: 1600, output: "Paperlane fits 5 members on its free plan where ours stops at 3", input: 1200, outputTokens: 690 },
    ],
    result: "Paperlane fits 5 members on its free plan where ours stops at 3.",
  },
  quillstack: {
    steps: [
      { tool: "search", target: "quillstack annual billing discount", ms: 1400, output: "The pricing page and a billing FAQ both cover yearly plans", detail: "5 results", input: 2900, outputTokens: 210 },
      { tool: "fetch", target: "quillstack.dev/pricing", ms: 1700, output: "Annual billing saves 20 percent and the trial runs for 14 days", detail: "Read 1,980 words", input: 12400, outputTokens: 380, failsWith: "The page returned 503 Service Unavailable" },
      { tool: "write", ms: 1500, output: "Quillstack leads with a 20 percent yearly saving, and we never show ours", input: 2100, outputTokens: 820 },
    ],
    result: "Quillstack leads with a 20 percent yearly saving, and we never show ours.",
  },
  driftboard: {
    steps: [
      { tool: "search", target: "driftboard business plan sso", ms: 1400, output: "Found the pricing page and an add-ons comparison table", detail: "7 results", input: 3000, outputTokens: 220 },
      { tool: "fetch", target: "driftboard.app/pricing", ms: 2100, output: "Business is $18 per seat, and SSO is a $4 add-on per seat", detail: "Read 2,710 words", input: 13100, outputTokens: 390 },
      { tool: "read", target: "docs/pricing.md", ms: 1400, output: "We include SSO only on Enterprise, which has no public price", detail: "Read 212 lines", input: 5200, outputTokens: 170 },
      { tool: "write", ms: 1700, output: "Driftboard sells SSO as a $4 add-on, while ours needs a sales call", input: 1900, outputTokens: 760 },
    ],
    result: "Driftboard sells SSO as a $4 add-on, while ours needs a sales call.",
  },
};

/** Used for any subtask you pass in without a script of its own. */
export const fallbackScript: LaneScript = {
  steps: [
    { tool: "search", target: "background for this subtask", ms: 1400, output: "Found a handful of relevant pages to read", detail: "5 results", input: 3000, outputTokens: 200 },
    { tool: "fetch", target: "the most relevant page", ms: 1800, output: "Read the page and pulled out the numbers that matter", detail: "Read 2,000 words", input: 11000, outputTokens: 340 },
    { tool: "write", ms: 1400, output: "Wrote a short finding for the lead agent", input: 1800, outputTokens: 640 },
  ],
  result: "Wrote a short finding for the lead agent.",
};

/** The lead agent's synthesis. A line starting with "- " is a list item. */
export const sampleSummary = [
  "We charge more than Notewise and Quillstack for a smaller package, and our free plan is the tightest of the five. Three changes would close the gap:",
  "- Cut Team to $10 per seat on yearly billing to match Notewise.",
  "- Raise the free plan from 3 to 5 members, as Paperlane does.",
  "- Show the yearly saving on the page and sell SSO as a paid add-on.",
].join("\n");

export const samplePlanUsage = { input: 4100, output: 620 };
export const sampleSummaryUsage = { input: 9800, output: 880 };
