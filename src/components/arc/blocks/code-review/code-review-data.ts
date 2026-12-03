/** Sample pull request for the code review block. Names, repository and code are fictional sample content. */

export type LineKind = "ctx" | "add" | "del" | "hunk";

/** One row of a diff. Line numbers are derived from the hunk starts, so a suggestion can rewrite lines and the numbers follow. */
export type DiffLine = { id: string; kind: LineKind; text: string; oldStart?: number; newStart?: number };

export type Language = "ts" | "md";

export type ReviewFile = { id: string; path: string; language: Language; status: "added" | "modified"; lines: DiffLine[] };

export type Person = { id: string; name: string; src: string };

export type ReviewComment = { id: string; author: Person; time: string; body: string };

export type Suggestion = { lineIds: string[]; before: string[]; after: string[] };

export type ReviewThread = {
  id: string;
  fileId: string;
  /** The thread sits under this line. */
  anchorId: string;
  /** Lines the thread covers, spoken and shown in its header. */
  label: string;
  comments: ReviewComment[];
  resolved: boolean;
  suggestion?: Suggestion;
  applied?: boolean;
  /** Part of your review that is not submitted yet. */
  pending?: boolean;
};

export type PullRequest = { number: number; title: string; repo: string; head: string; base: string; commits: number; author: Person; opened: string };

export const PEOPLE = {
  daniel: { id: "daniel", name: "Daniel Kim", src: "/media/people/daniel-kim.svg" },
  marcus: { id: "marcus", name: "Marcus Johnson", src: "/media/people/marcus-johnson.svg" },
  chloe: { id: "chloe", name: "Chloe Nguyen", src: "/media/people/chloe-nguyen.svg" },
  olivia: { id: "olivia", name: "Olivia Bennett", src: "/media/people/olivia-bennett.svg" },
} satisfies Record<string, Person>;

export const VIEWER: Person = PEOPLE.olivia;

export const PULL: PullRequest = {
  number: 2184,
  title: "Retry failed webhook deliveries with backoff",
  repo: "halden/api",
  head: "daniel/webhook-backoff",
  base: "main",
  commits: 4,
  author: PEOPLE.daniel,
  opened: "2 hours ago",
};

/** Parses a unified hunk written with +, - and space prefixes. */
function hunk(fileId: string, key: string, oldStart: number, newStart: number, context: string, body: string): DiffLine[] {
  const rows = body.replace(/^\n/, "").replace(/\n$/, "").split("\n");
  return [
    { id: `${fileId}-${key}`, kind: "hunk", text: context, oldStart, newStart },
    ...rows.map((row, i): DiffLine => {
      const sign = row[0];
      return { id: `${fileId}-${key}-${i}`, kind: sign === "+" ? "add" : sign === "-" ? "del" : "ctx", text: row.slice(1) };
    }),
  ];
}

export const FILES: ReviewFile[] = [
  {
    id: "backoff",
    path: "src/webhooks/backoff.ts",
    language: "ts",
    status: "added",
    lines: hunk("backoff", "a", 0, 1, "", `
+export const MAX_ATTEMPTS = 8;
+const BASE_DELAY_MS = 30_000;
+
+/**
+ * Exponential backoff with full jitter, so retries from many
+ * endpoints never land on the queue at the same moment.
+ */
+export function nextDelay(attempt: number, random = Math.random) {
+  const ceiling = BASE_DELAY_MS * 2 ** (attempt - 1);
+  return Math.round(random() * ceiling);
+}`),
  },
  {
    id: "deliver",
    path: "src/webhooks/deliver.ts",
    language: "ts",
    status: "modified",
    lines: [
      ...hunk("deliver", "a", 1, 1, "", `
 import { signPayload } from \"./sign\";
+import { MAX_ATTEMPTS, nextDelay } from \"./backoff\";
+import { markEndpointFailing } from \"./endpoints\";
 import type { Endpoint, WebhookEvent } from \"./types\";
 import { queue } from \"../queues\";`),
      ...hunk("deliver", "b", 24, 26, "export async function deliver(", `
 export async function deliver(event: WebhookEvent, endpoint: Endpoint, attempt = 1) {
   const body = JSON.stringify(event.payload);
   const signature = signPayload(body, endpoint.secret);

   const response = await fetch(endpoint.url, {
     method: "POST",
     headers: { "content-type": "application/json", "x-halden-signature": signature },
     body,
+    signal: AbortSignal.timeout(10_000),
   });

-  if (!response.ok) {
-    await queue.webhooks.add(event, { delay: 60_000 });
-    return { delivered: false };
-  }
-  return { delivered: true };
+  if (response.ok) return { delivered: true, attempt };
+
+  if (attempt >= MAX_ATTEMPTS) {
+    await markEndpointFailing(endpoint.id, response.status);
+    return { delivered: false, attempt };
+  }
+
+  const delay = nextDelay(attempt);
+  await queue.webhooks.add(event, { delay, attempt: attempt + 1 });
+  return { delivered: false, attempt, retryIn: delay };
 }`),
    ],
  },
  {
    id: "test",
    path: "src/webhooks/deliver.test.ts",
    language: "ts",
    status: "modified",
    lines: hunk("test", "a", 18, 18, "describe(\"deliver\", () => {", `
   it("marks the event delivered on a 2xx", async () => {
     mockFetch(200);
-    expect(await deliver(event, endpoint)).toEqual({ delivered: true });
+    expect(await deliver(event, endpoint)).toEqual({ delivered: true, attempt: 1 });
   });
+
+  it("schedules a retry with backoff on a 5xx", async () => {
+    mockFetch(503);
+    const result = await deliver(event, endpoint, 2);
+    expect(result).toMatchObject({ delivered: false, attempt: 2 });
+    expect(queue.webhooks.add).toHaveBeenCalledWith(event, expect.objectContaining({ attempt: 3 }));
+  });
+
+  it("stops after the last attempt", async () => {
+    mockFetch(500);
+    await deliver(event, endpoint, MAX_ATTEMPTS);
+    expect(markEndpointFailing).toHaveBeenCalledWith(endpoint.id, 500);
+    expect(queue.webhooks.add).not.toHaveBeenCalled();
+  });
 });`),
  },
  {
    id: "queues",
    path: "src/config/queues.ts",
    language: "ts",
    status: "modified",
    lines: hunk("queues", "a", 4, 4, "export const queue = {", `
 export const queue = {
-  webhooks: createQueue("webhooks", { concurrency: 20 }),
+  webhooks: createQueue("webhooks", { concurrency: 20, removeOnComplete: 1_000 }),
   emails: createQueue("emails", { concurrency: 5 }),
 };`),
  },
  {
    id: "docs",
    path: "docs/webhooks.md",
    language: "md",
    status: "modified",
    lines: hunk("docs", "a", 41, 41, "## Retries", `
 ## Retries

-Failed deliveries are retried once after a minute.
+Failed deliveries are retried up to 8 times with exponential backoff
+and full jitter, starting at 30 seconds. After the last attempt the
+endpoint is marked as failing and the workspace owner gets an email.`),
  },
];

export const THREADS: ReviewThread[] = [
  {
    id: "t-cap",
    fileId: "backoff",
    anchorId: "backoff-a-8",
    label: "Line 9",
    resolved: false,
    comments: [
      { id: "c-cap", author: PEOPLE.marcus, time: "38 min ago", body: "Without a cap, the eighth attempt can wait over an hour. Can we hold the ceiling at 15 minutes so the whole schedule stays inside the retry window?" },
    ],
    suggestion: {
      lineIds: ["backoff-a-8"],
      before: ["  const ceiling = BASE_DELAY_MS * 2 ** (attempt - 1);"],
      after: ["  const ceiling = Math.min(BASE_DELAY_MS * 2 ** (attempt - 1), 15 * 60_000);"],
    },
  },
  {
    id: "t-jitter",
    fileId: "backoff",
    anchorId: "backoff-a-6",
    label: "Lines 4–7",
    resolved: true,
    comments: [
      { id: "c-jitter-1", author: PEOPLE.chloe, time: "52 min ago", body: "Full jitter can retry almost instantly on the first attempt. Is that intended?" },
      { id: "c-jitter-2", author: PEOPLE.daniel, time: "41 min ago", body: "Yes. The first retry is cheap and most failures are a single dropped connection. The new test covers the spread." },
    ],
  },
];

