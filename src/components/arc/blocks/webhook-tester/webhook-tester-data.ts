/** Types, sample events, sample deliveries and the simulated endpoint for the webhook tester. */

export interface WebhookEventType {
  /** The event name sent in the payload, such as "invoice.paid". */
  type: string;
  /** The default payload for this event, as an object or a JSON string. */
  payload: unknown;
}

export interface WebhookTestRequest {
  url: string;
  event: string;
  /** The raw JSON body, exactly as signed and sent. */
  body: string;
  headers: Record<string, string>;
  /** Unix seconds used in the signature. */
  timestamp: number;
  /** Hex HMAC SHA-256 of `${timestamp}.${body}` with the signing secret. */
  signature: string;
}

export interface WebhookTestResponse {
  /** HTTP status. Use 0 when no response arrived (a timeout or a refused connection). */
  status: number;
  durationMs: number;
  headers?: Record<string, string>;
  body?: string;
  /** Short reason when no response arrived, such as "No response after 10 s". */
  error?: string;
  timedOut?: boolean;
}

export interface WebhookDelivery {
  id: string;
  event: string;
  /** Display time, such as "14:28:06". */
  time: string;
  request: WebhookTestRequest;
  /** Missing while the delivery is in flight. */
  response?: WebhookTestResponse;
}

export const SAMPLE_ENDPOINT = "https://api.northwind.dev/webhooks/stripe";
export const SAMPLE_SECRET = "whsec_9vXc2Lq8RkT4mN7bP1sZ";
/** 27 Oct 2026, 14:32:08: the sample deliveries sit just before this moment. */
export const BASE_TS = 1793111528;

export const webhookTesterEvents: WebhookEventType[] = [
  {
    type: "invoice.paid",
    payload: {
      id: "evt_1QhT8sKZ3v2Lw9Xc",
      type: "invoice.paid",
      created: BASE_TS,
      livemode: false,
      data: { object: { id: "in_1QhT8rKZ3v2Lw9Xc", customer: "cus_RkN4b7TzqP1m", amount_paid: 4900, currency: "usd", status: "paid", hosted_invoice_url: null } },
    },
  },
  {
    type: "customer.created",
    payload: {
      id: "evt_1QhT2aKZ3v2Lw4Rn",
      type: "customer.created",
      created: BASE_TS,
      livemode: false,
      data: { object: { id: "cus_RkN4b7TzqP1m", email: "maya.okafor@lumen.studio", name: "Maya Okafor", currency: "usd", delinquent: false } },
    },
  },
  {
    type: "customer.subscription.updated",
    payload: {
      id: "evt_1QhSz4KZ3v2Lw8Jd",
      type: "customer.subscription.updated",
      created: BASE_TS,
      livemode: false,
      data: { object: { id: "sub_1QhSz3KZ3v2Lw8Jd", customer: "cus_RkN4b7TzqP1m", status: "active", plan: "team_annual", quantity: 12, cancel_at_period_end: false } },
    },
  },
  {
    type: "checkout.session.completed",
    payload: {
      id: "evt_1QhSq9KZ3v2Lw1Te",
      type: "checkout.session.completed",
      created: BASE_TS,
      livemode: false,
      data: { object: { id: "cs_test_a1Kq8ZpR2vN7", customer: "cus_RkN4b7TzqP1m", amount_total: 58800, currency: "usd", payment_status: "paid", mode: "subscription" } },
    },
  },
  {
    type: "payment_intent.payment_failed",
    payload: {
      id: "evt_1QhSk2KZ3v2Lw6Wb",
      type: "payment_intent.payment_failed",
      created: BASE_TS,
      livemode: false,
      data: { object: { id: "pi_3QhSk1KZ3v2Lw6Wb", amount: 4900, currency: "usd", last_payment_error: { code: "card_declined", decline_code: "insufficient_funds" } } },
    },
  },
];

export const toJson = (payload: unknown) => typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);

export function responseHeaders(status: number, body: string, date: Date, requestId: string): Record<string, string> {
  return {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(new TextEncoder().encode(body).length),
    date: date.toUTCString(),
    server: "Vercel",
    "x-request-id": requestId,
    "x-vercel-id": `fra1::iad1::${requestId.slice(4, 9).toLowerCase()}-${date.getTime()}`,
    ...(status >= 500 ? { "x-vercel-error": "FUNCTION_INVOCATION_FAILED" } : {}),
  };
}

export function requestHeaders(timestamp: number, signature: string, body: string): Record<string, string> {
  return {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(new TextEncoder().encode(body).length),
    "user-agent": "Stripe/1.0 (+https://stripe.com/docs/webhooks)",
    "stripe-signature": `t=${timestamp},v1=${signature}`,
  };
}

const sampleSig = (seed: string) => Array.from({ length: 64 }, (_, i) => "0123456789abcdef"[(seed.charCodeAt(i % seed.length) * (i + 7)) % 16]).join("");

function sample(id: string, event: string, time: string, ts: number, response: WebhookTestResponse): WebhookDelivery {
  const body = toJson(webhookTesterEvents.find(e => e.type === event)?.payload ?? {});
  const signature = sampleSig(id);
  return { id, event, time, request: { url: SAMPLE_ENDPOINT, event, body, headers: requestHeaders(ts, signature, body), timestamp: ts, signature }, response };
}

const ok = (durationMs: number, ts: number, requestId: string): WebhookTestResponse => {
  const body = "{\n  \"received\": true\n}";
  return { status: 200, durationMs, body, headers: responseHeaders(200, body, new Date(ts * 1000), requestId) };
};

export const webhookTesterDeliveries: WebhookDelivery[] = [
  sample("msg_2Lq8RkT4mN", "invoice.paid", "14:28:06", BASE_TS - 242, ok(184, BASE_TS - 242, "req_8fK2nQ4tVw")),
  sample("msg_2Lp1XcV9sB", "customer.subscription.updated", "14:11:42", BASE_TS - 1226, (() => {
    const body = "{\n  \"error\": \"Cannot read properties of undefined (reading 'plan')\"\n}";
    return { status: 500, durationMs: 1204, body, headers: responseHeaders(500, body, new Date((BASE_TS - 1226) * 1000), "req_3Hd7pLm2Qa") };
  })()),
  sample("msg_2Ln7GhD3wE", "customer.created", "13:57:19", BASE_TS - 2089, ok(96, BASE_TS - 2089, "req_6Tz1cRb8Nk")),
  sample("msg_2Lm4JkP8yR", "payment_intent.payment_failed", "13:40:03", BASE_TS - 3125, { status: 0, durationMs: 10000, timedOut: true, error: "No response after 10 s. Return a 2xx before doing slow work." }),
  sample("msg_2Lk9MnQ2zT", "checkout.session.completed", "13:22:51", BASE_TS - 4157, ok(212, BASE_TS - 4157, "req_2Wq5vYx7Je")),
];

const LATENCIES = [184, 162, 207, 143, 231, 176, 198];
let latencyIndex = 0;
const randomId = (prefix: string, length = 10) => prefix + Array.from({ length }, () => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 56)]).join("");
export const newDeliveryId = () => randomId("msg_");

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});

/** The simulated endpoint: localhost is unreachable, everything else answers 200 with a plausible latency. */
export async function simulateDelivery(request: WebhookTestRequest, signal: AbortSignal): Promise<WebhookTestResponse> {
  let host = "";
  try { host = new URL(request.url).hostname; } catch { /* validated before sending */ }
  if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) {
    await wait(520, signal);
    return { status: 0, durationMs: 31, error: `Connection refused by ${host}. Expose it with a tunnel such as stripe listen.` };
  }
  const durationMs = LATENCIES[latencyIndex++ % LATENCIES.length];
  await wait(560, signal);
  return ok(durationMs, Math.floor(Date.now() / 1000), randomId("req_"));
}

/** Real HMAC SHA-256 with WebCrypto, falling back to a stable placeholder where crypto.subtle is unavailable. */
export async function signPayload(secret: string, timestamp: number, body: string): Promise<string> {
  const subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (!subtle) return sampleSig(`${timestamp}${body.length}${secret}`);
  const enc = new TextEncoder();
  const key = await subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await subtle.sign("HMAC", key, enc.encode(`${timestamp}.${body}`));
  return Array.from(new Uint8Array(mac), byte => byte.toString(16).padStart(2, "0")).join("");
}

const REASONS: Record<number, string> = { 200: "OK", 201: "Created", 202: "Accepted", 204: "No content", 400: "Bad request", 401: "Unauthorized", 403: "Forbidden", 404: "Not found", 405: "Not allowed", 408: "Timeout", 410: "Gone", 422: "Unprocessable", 429: "Rate limited", 500: "Server error", 502: "Bad gateway", 503: "Unavailable", 504: "Gateway timeout" };
export const reason = (status: number) => REASONS[status] ?? (status >= 500 ? "Server error" : status >= 400 ? "Client error" : status >= 300 ? "Redirect" : "OK");

export function formatMs(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1).replace(/\.?0+$/, "")} s`;
}

/** Wall clock time as 14:32:08. Pass a Date to format a specific moment. */
export const nowTime = (d = new Date()) => {
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, "0")).join(":");
};
