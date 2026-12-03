import { avatar, type PersonId } from "../../lib/media";

/** A team that owns part of the code. The hue tints its dot in the product window. */
export interface HeroAuroraTeam {
  id: string;
  name: string;
  /** Issue identifier prefix, like WEB. */
  key: string;
  /** Hue in degrees for the team dot. */
  hue: number;
}

export interface HeroAuroraPerson {
  name: string;
  src?: string;
}

/** A routed issue in the triage list. */
export interface HeroAuroraIssue {
  /** Identifier, like WEB-728. */
  id: string;
  title: string;
  team: string;
  assignee: HeroAuroraPerson;
  /** Short age, like 2h. */
  age: string;
  /** Why it went to this team, one short line each. Two or three read best. */
  reasons: readonly string[];
}

/** An incoming report. It arrives untriaged, then resolves to a team, an assignee and its reasons. */
export type HeroAuroraReport = Omit<HeroAuroraIssue, "id" | "age">;

const face = (id: PersonId, name: string): HeroAuroraPerson => ({ name, src: avatar(id) });

export const heroAuroraTeams: readonly HeroAuroraTeam[] = [
  { id: "web", name: "Web", key: "WEB", hue: 250 },
  { id: "mobile", name: "Mobile", key: "MOB", hue: 160 },
  { id: "platform", name: "Platform", key: "PLT", hue: 300 },
];

export const heroAuroraIssues: readonly HeroAuroraIssue[] = [
  { id: "WEB-730", title: "Date picker opens behind the command bar", team: "web", assignee: face("marcus-johnson", "Marcus Johnson"), age: "2h", reasons: ["Layering bug in ui/Popover.tsx, owned by Web", "Marcus changed the command bar z-index on Tuesday"] },
  { id: "PLT-316", title: "Rate limit headers missing on 429 responses", team: "platform", assignee: face("olivia-bennett", "Olivia Bennett"), age: "3h", reasons: ["Response built in gateway/limits.go, owned by Platform", "Two API customers reported it within an hour"] },
  { id: "MOB-91", title: "Keyboard covers the reply field on small iPhones", team: "mobile", assignee: face("jasmine-brooks", "Jasmine Brooks"), age: "5h", reasons: ["Screen recording shows ios/Composer.swift", "Linked to the iOS 19 layout project"] },
  { id: "WEB-729", title: "Invite link expires after the first click", team: "web", assignee: face("emma-collins", "Emma Collins"), age: "1d", reasons: ["Token check in web/invites/accept.ts, owned by Web", "Emma is on triage duty this week"] },
  { id: "PLT-315", title: "Nightly backup job skips the audit table", team: "platform", assignee: face("nathan-cole", "Nathan Cole"), age: "1d", reasons: ["Job defined in infra/backup.yaml, owned by Platform", "Marked urgent: audit data has a legal hold"] },
  { id: "MOB-90", title: "Widget shows yesterday's cycle after midnight", team: "mobile", assignee: face("daniel-kim", "Daniel Kim"), age: "2d", reasons: ["Timeline refresh in widgets/CycleWidget.swift", "Only reported on devices set to UTC+10"] },
];

/** Reports that arrive one at a time: the first on load, the rest each time a visitor files a test issue. */
export const heroAuroraReports: readonly HeroAuroraReport[] = [
  { title: "Offline edits lost when the app returns from background", team: "mobile", assignee: face("daniel-kim", "Daniel Kim"), reasons: ["Stack trace points to ios/SyncEngine.swift, owned by Mobile", "Same crash as MOB-88, linked as a duplicate", "Daniel is on call for Mobile this week"] },
  { title: "Checkout button stays disabled after a promo code", team: "web", assignee: face("emma-collins", "Emma Collins"), reasons: ["Error raised in checkout/PromoField.tsx, owned by Web", "Three similar reports merged into this one"] },
  { title: "Webhook retries fire twice for the same event", team: "platform", assignee: face("olivia-bennett", "Olivia Bennett"), reasons: ["Retries logged by delivery-worker, owned by Platform", "Started after deploy 2291 on Monday"] },
  { title: "Push notifications arrive with an empty title on Android", team: "mobile", assignee: face("mateo-alvarez", "Mateo Alvarez"), reasons: ["Payload parsed in android/PushService.kt, owned by Mobile", "Only on Android 16, 41 reports since Friday"] },
  { title: "CSV export drops rows with emoji in the name", team: "web", assignee: face("marcus-johnson", "Marcus Johnson"), reasons: ["Encoding bug in web/export/csv.ts, owned by Web", "Marcus wrote the exporter, so he gets the first look"] },
];

export const heroAuroraCopy = {
  product: "Halyard",
  workspace: "Tidewater",
  title: "Every issue finds its owner",
  description: "Halyard reads each new report, links the duplicates and hands it to the team that owns the code. Your cycle starts with decisions, not sorting.",
  startLabel: "Start free",
  startDoneLabel: "Workspace ready",
  fileLabel: "File a test issue",
  footnote: "Free for teams up to 10. No card needed.",
  routedToday: 37,
};
