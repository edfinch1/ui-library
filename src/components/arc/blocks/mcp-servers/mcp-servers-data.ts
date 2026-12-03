/** Types, sample servers and the connect directory for the MCP servers block. Endpoints and token counts are sample values. */

export type McpBrand =
  | "github" | "linear" | "notion" | "slack" | "sentry" | "stripe" | "postgresql" | "figma"
  | "vercel" | "supabase" | "cloudflare" | "googledrive" | "atlassian" | "datadog" | "hubspot" | "asana"
  | "posthog" | "airtable" | "docker" | "zendesk" | "intercom" | "gmail" | "googlecalendar";

/** Connected: tools load into context. Needs sign in: the token expired or was revoked. Error: the server failed to answer. */
export type McpStatus = "connected" | "needs-auth" | "error";
/** Remote servers speak streamable HTTP; local servers run as a process on this machine over stdio. */
export type McpTransport = "remote" | "local";
/** The default the agent uses before calling a tool: ask a person every time, or run read tools without asking. */
export type McpPermission = "ask" | "allow-reads";
export type McpAccess = "read" | "write";

export interface McpTool {
  /** Stable id, usually the tool name the server reports. */
  id: string;
  /** Tool name as the model sees it, for example `create_issue`. */
  name: string;
  access: McpAccess;
  /** Tokens the tool's name, description and input schema take in the context window. */
  tokens: number;
  enabled: boolean;
}

export interface McpServer {
  id: string;
  name: string;
  /** Picks a real mark. Leave unset for the generic MCP mark. */
  brand?: McpBrand;
  transport: McpTransport;
  /** Remote URL or local command, shown in the server's details. */
  endpoint?: string;
  status: McpStatus;
  /** What went wrong, shown when status is "error". */
  error?: string;
  permission?: McpPermission;
  /** What the sign in screen lists. Derived from the tools when unset. */
  scopes?: string[];
  /** Tools the server reported. Only enabled tools of connected servers count toward context. */
  tools: McpTool[];
}

export interface McpDirectoryEntry {
  id: string;
  name: string;
  brand?: McpBrand;
  /** One line about what the tools reach. */
  description: string;
  transport: McpTransport;
  endpoint?: string;
  /** "oauth" shows the sign in step before tools are discovered; "none" goes straight to discovery. */
  auth: "oauth" | "none";
  scopes?: string[];
  /** Tools the simulated discovery reports. Reads start on, writes start off. */
  tools: Omit<McpTool, "enabled">[];
}

/** What onConnect receives: a directory entry, a pasted URL, a sign in for an existing server, or a retry after an error. */
export interface McpConnectRequest {
  kind: "directory" | "url" | "reconnect" | "retry";
  serverId: string;
  name: string;
  transport: McpTransport;
  endpoint?: string;
}

/** A remove waiting out its undo window. */
export interface PendingRemoval { server: McpServer; index: number; key: number }

const tool = (name: string, access: McpAccess, tokens: number, enabled = access === "read"): McpTool => ({ id: name, name, access, tokens, enabled });

/** The sample agent: 18 tools on across six connected servers, 6.4k tokens of context. */
export const demoServers: McpServer[] = [
  {
    id: "github", name: "GitHub", brand: "github", transport: "remote", endpoint: "https://api.githubcopilot.com/mcp/", status: "connected", permission: "allow-reads",
    tools: [tool("search_code", "read", 420), tool("get_pull_request", "read", 290), tool("list_issues", "read", 400), tool("create_issue", "write", 420, true), tool("create_pull_request", "write", 640, true), tool("merge_pull_request", "write", 360, false)],
  },
  {
    id: "linear", name: "Linear", brand: "linear", transport: "remote", endpoint: "https://mcp.linear.app/mcp", status: "connected", permission: "allow-reads",
    tools: [tool("list_issues", "read", 310), tool("get_issue", "read", 260), tool("create_issue", "write", 450, true), tool("update_issue", "write", 480, false), tool("list_projects", "read", 260, false)],
  },
  {
    id: "notion", name: "Notion", brand: "notion", transport: "remote", endpoint: "https://mcp.notion.com/mcp", status: "needs-auth", permission: "ask",
    scopes: ["Search and read pages you share with it", "Create pages and add comments"],
    tools: [tool("search", "read", 380), tool("fetch", "read", 300), tool("create_pages", "write", 520, false), tool("update_page", "write", 460, false)],
  },
  {
    id: "slack", name: "Slack", brand: "slack", transport: "remote", endpoint: "https://mcp.slack.com/mcp", status: "connected", permission: "ask",
    tools: [tool("search_messages", "read", 360), tool("get_thread", "read", 280, false), tool("list_channels", "read", 240), tool("post_message", "write", 420, true)],
  },
  {
    id: "sentry", name: "Sentry", brand: "sentry", transport: "remote", endpoint: "https://mcp.sentry.dev/mcp", status: "error", permission: "allow-reads",
    error: "tools/list timed out after 30 seconds",
    tools: [tool("search_issues", "read", 330), tool("get_issue_details", "read", 410), tool("update_issue_status", "write", 300, false)],
  },
  {
    id: "stripe", name: "Stripe", brand: "stripe", transport: "remote", endpoint: "https://mcp.stripe.com", status: "connected", permission: "ask",
    tools: [tool("list_customers", "read", 320), tool("list_invoices", "read", 290), tool("create_refund", "write", 350, false), tool("create_payment_link", "write", 420, false)],
  },
  {
    id: "postgresql", name: "PostgreSQL", brand: "postgresql", transport: "local", endpoint: "npx @northwind/mcp-postgres postgres://localhost/analytics", status: "connected", permission: "allow-reads",
    tools: [tool("query", "read", 290), tool("list_tables", "read", 180), tool("describe_table", "read", 260)],
  },
  {
    id: "figma", name: "Figma", brand: "figma", transport: "local", endpoint: "http://127.0.0.1:3845/mcp", status: "connected", permission: "allow-reads",
    tools: [tool("get_design_context", "read", 610), tool("get_screenshot", "read", 240), tool("get_variable_defs", "read", 300, false)],
  },
];

const entryTool = (name: string, access: McpAccess, tokens: number) => ({ id: name, name, access, tokens });

export const demoDirectory: McpDirectoryEntry[] = [
  { id: "vercel", name: "Vercel", brand: "vercel", description: "Deployments, build logs and project settings", transport: "remote", endpoint: "https://mcp.vercel.com", auth: "oauth",
    scopes: ["Read projects, deployments and build logs", "Create preview deployments"],
    tools: [entryTool("list_projects", "read", 240), entryTool("list_deployments", "read", 310), entryTool("get_build_logs", "read", 380), entryTool("create_deployment", "write", 460), entryTool("promote_deployment", "write", 330)] },
  { id: "supabase", name: "Supabase", brand: "supabase", description: "Tables, SQL and edge functions", transport: "remote", endpoint: "https://mcp.supabase.com/mcp", auth: "oauth",
    scopes: ["Read tables and run read only SQL", "Apply migrations and deploy functions"],
    tools: [entryTool("list_tables", "read", 220), entryTool("execute_sql", "read", 360), entryTool("apply_migration", "write", 420), entryTool("deploy_edge_function", "write", 480)] },
  { id: "datadog", name: "Datadog", brand: "datadog", description: "Metrics, monitors and logs", transport: "remote", endpoint: "https://mcp.datadoghq.com/mcp", auth: "oauth",
    scopes: ["Read metrics, monitors and logs", "Mute and unmute monitors"],
    tools: [entryTool("query_metrics", "read", 420), entryTool("search_logs", "read", 390), entryTool("list_monitors", "read", 260), entryTool("mute_monitor", "write", 280)] },
  { id: "cloudflare", name: "Cloudflare", brand: "cloudflare", description: "Workers, KV namespaces and DNS records", transport: "remote", endpoint: "https://bindings.mcp.cloudflare.com/mcp", auth: "oauth",
    scopes: ["Read Workers, KV and DNS", "Edit DNS records"],
    tools: [entryTool("workers_list", "read", 230), entryTool("kv_get", "read", 210), entryTool("dns_records_list", "read", 280), entryTool("dns_record_update", "write", 390)] },
  { id: "googledrive", name: "Google Drive", brand: "googledrive", description: "Search and read files in shared drives", transport: "remote", endpoint: "https://drivemcp.googleapis.com/mcp", auth: "oauth",
    scopes: ["See and download files in your Drive"],
    tools: [entryTool("search_files", "read", 340), entryTool("read_file", "read", 260)] },
  { id: "atlassian", name: "Atlassian", brand: "atlassian", description: "Jira issues and Confluence pages", transport: "remote", endpoint: "https://mcp.atlassian.com/v1/sse", auth: "oauth",
    scopes: ["Read Jira issues and Confluence pages", "Create and edit issues"],
    tools: [entryTool("search_jira", "read", 380), entryTool("get_confluence_page", "read", 290), entryTool("create_jira_issue", "write", 470), entryTool("add_comment", "write", 260)] },
  { id: "hubspot", name: "HubSpot", brand: "hubspot", description: "Contacts, companies and deals", transport: "remote", endpoint: "https://mcp.hubspot.com", auth: "oauth",
    scopes: ["Read contacts, companies and deals", "Add notes to records"],
    tools: [entryTool("search_contacts", "read", 330), entryTool("get_deal", "read", 270), entryTool("create_note", "write", 300)] },
  { id: "posthog", name: "PostHog", brand: "posthog", description: "Product analytics, insights and feature flags", transport: "remote", endpoint: "https://mcp.posthog.com/mcp", auth: "oauth",
    scopes: ["Read insights and feature flags", "Update feature flag rollouts"],
    tools: [entryTool("query_insight", "read", 410), entryTool("list_feature_flags", "read", 230), entryTool("update_feature_flag", "write", 360)] },
  { id: "asana", name: "Asana", brand: "asana", description: "Tasks, projects and comments", transport: "remote", endpoint: "https://mcp.asana.com/sse", auth: "oauth",
    scopes: ["Read tasks and projects", "Create tasks and comments"],
    tools: [entryTool("search_tasks", "read", 300), entryTool("get_project", "read", 240), entryTool("create_task", "write", 380)] },
  { id: "airtable", name: "Airtable", brand: "airtable", description: "Bases, tables and records", transport: "remote", endpoint: "https://mcp.airtable.com/mcp", auth: "oauth",
    scopes: ["Read bases and records", "Create and update records"],
    tools: [entryTool("list_bases", "read", 200), entryTool("search_records", "read", 310), entryTool("update_records", "write", 400)] },
  { id: "docker", name: "Docker", brand: "docker", description: "Containers and images on this machine", transport: "local", endpoint: "docker mcp gateway run", auth: "none",
    tools: [entryTool("list_containers", "read", 210), entryTool("container_logs", "read", 260), entryTool("restart_container", "write", 240)] },
];

/** The demo's first connect to these entries fails during discovery, to show the error state and Try again. */
export const DEMO_FAIL_ONCE = new Set(["datadog"]);

/** Two tools most remote servers expose, used when a pasted URL is connected without an onConnect handler. */
export const genericTools: Omit<McpTool, "enabled">[] = [entryTool("search", "read", 280), entryTool("fetch", "read", 240)];

export const isLive = (server: McpServer) => server.status === "connected";
export const liveTokens = (server: McpServer) => isLive(server) ? server.tools.reduce((sum, item) => sum + (item.enabled ? item.tokens : 0), 0) : 0;
export const liveTools = (server: McpServer) => isLive(server) ? server.tools.filter(item => item.enabled).length : 0;

/** 6400 → "6.4k", 640 → "640". */
export function formatTokens(value: number) {
  if (value < 1000) return `${Math.round(value)}`;
  const thousands = Math.round(value / 100) / 10;
  return `${Number.isInteger(thousands) ? thousands.toFixed(0) : thousands.toFixed(1)}k`;
}

/** Counter parts for a token amount, so the number rolls with tabular digits while the k suffix stays still. */
export function tokenCounter(value: number) {
  if (value < 1000) return { value: Math.round(value), decimals: 0, suffix: "" };
  return { value: Math.round(value / 100) / 10, decimals: 1, suffix: "k" };
}

/** Scopes for the sign in screen when the server does not list its own. */
export function scopesFor(tools: { access: McpAccess }[], name: string) {
  const reads = tools.filter(item => item.access === "read").length;
  const writes = tools.length - reads;
  return [
    reads ? `Read data in ${name}` : null,
    writes ? `Make changes in ${name} when you allow it` : null,
  ].filter((line): line is string => !!line);
}

/** A display name for a pasted server URL: its host without the usual mcp prefix. */
export function nameFromUrl(url: URL) {
  return url.hostname.replace(/^(www|mcp|api)\./, "") || url.hostname;
}

/** Accepts http and https URLs only; local servers through a command are added in code. */
export function parseServerUrl(value: string): URL | null {
  const text = value.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url;
  } catch {
    return null;
  }
}

export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "server";
