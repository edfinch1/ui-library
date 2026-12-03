import { avatar } from "../../lib/media";

/** Sample help content for Fernway, a project tool. Replace it with articles from your docs or support CMS. */

export type HelpIcon = "start" | "billing" | "team" | "integrations" | "security" | "troubleshooting";
export type HelpTone = "teal" | "sky" | "orchid" | "violet" | "rose" | "amber" | "green";
export type HelpStatus = "published" | "draft" | "review";
/** Brand marks drawn next to integration articles. */
export type HelpBrand = "slack" | "github" | "google" | "microsoft";

export interface HelpCategory {
  id: string;
  name: string;
  description: string;
  icon: HelpIcon;
  /** Dot colour in the sidebar and list. Defaults by position. */
  tone?: HelpTone;
}

export interface HelpSection {
  id: string;
  heading: string;
  paragraphs: string[];
  /** Optional numbered steps shown after the paragraphs. */
  steps?: string[];
}

export interface HelpAuthor {
  name: string;
  avatar?: string;
}

export interface HelpArticle {
  id: string;
  title: string;
  categoryId: string;
  summary: string;
  /** A display date such as "Nov 9, 2026". Also used to sort by recency. */
  updated: string;
  minutes: number;
  popular?: boolean;
  sections: HelpSection[];
  /** Default "published". Drafts and articles in review stay off the help site. */
  status?: HelpStatus;
  /** Views over the last 30 days. */
  views?: number;
  /** Reader votes on "Was this helpful?". */
  votes?: { up: number; down: number };
  author?: HelpAuthor;
  /** The date of the last content review, such as "Oct 28, 2026". */
  reviewed?: string;
  brand?: HelpBrand;
  /** Who can read it on the help site. Default "public". */
  visibility?: "public" | "customers";
}

export interface HelpSearchQuery {
  query: string;
  /** Searches over the last 30 days. */
  count: number;
  /** Share of searches that opened a result, 0 to 1. */
  clickRate: number;
  articleId?: string;
}

export interface HelpMissedSearch {
  query: string;
  count: number;
  last: string;
}

export interface HelpFeedbackItem {
  id: string;
  articleId: string;
  helpful: boolean;
  comment: string;
  name: string;
  company: string;
  avatar?: string;
  date: string;
  resolved?: boolean;
}

const hannah: HelpAuthor = { name: "Hannah Walsh", avatar: avatar("hannah-walsh") };
const sofia: HelpAuthor = { name: "Sofia Ramirez", avatar: avatar("sofia-ramirez") };
const daniel: HelpAuthor = { name: "Daniel Kim", avatar: avatar("daniel-kim") };
const jordan: HelpAuthor = { name: "Jordan Reyes", avatar: avatar("jordan-reyes") };

export const sampleViewer: HelpAuthor & { email: string } = { ...jordan, email: "jordan@fernway.app" };

/** Reviews on or after this date count toward the quarterly review. */
export const reviewQuarterStart = "Oct 1, 2026";
export const today = "Nov 12, 2026";

export const sampleCategories: HelpCategory[] = [
  { id: "start", name: "Getting started", description: "Set up your workspace and invite your team.", icon: "start", tone: "teal" },
  { id: "billing", name: "Account and billing", description: "Plans, invoices, payment methods, and receipts.", icon: "billing", tone: "amber" },
  { id: "team", name: "Workspaces and teams", description: "Roles, permissions, and guest access.", icon: "team", tone: "violet" },
  { id: "integrations", name: "Integrations", description: "Connect Slack, GitHub, Google Drive, and more.", icon: "integrations", tone: "sky" },
  { id: "security", name: "Security and privacy", description: "Single sign-on, two-factor, and data exports.", icon: "security", tone: "green" },
  { id: "troubleshooting", name: "Troubleshooting", description: "Fix sync issues, sign-in problems, and errors.", icon: "troubleshooting", tone: "rose" },
];

export const sampleArticles: HelpArticle[] = [
  {
    id: "create-workspace", title: "Create your first workspace", categoryId: "start", summary: "Name your workspace, pick a URL, and set up your first project.", updated: "Oct 28, 2026", minutes: 2,
    status: "published", views: 3120, votes: { up: 212, down: 14 }, author: hannah, reviewed: "Oct 28, 2026",
    sections: [
      { id: "create", heading: "Create the workspace", paragraphs: ["After you sign up, choose a name and a URL for your workspace. You can change both later in Settings, then General.", "Your URL is where your team signs in, such as fernway.app/acme. Pick something short that your team will recognise."] },
      { id: "project", heading: "Start a project", paragraphs: ["Select New project, pick a template or start blank, and invite the people you work with."], steps: ["Select New project in the sidebar.", "Choose Product launch, Client work, or Blank.", "Name the project and choose who can see it.", "Select Create project."] },
      { id: "next", heading: "What to do next", paragraphs: ["Invite your team, connect Slack so updates reach the right channel, and import any work you are moving from another tool."] },
    ],
  },
  {
    id: "invite-teammates", title: "Invite teammates to your workspace", categoryId: "start", summary: "Send invites by email or share a link, and choose what each person can do.", updated: "Nov 9, 2026", minutes: 3, popular: true,
    status: "published", views: 4870, votes: { up: 386, down: 22 }, author: hannah, reviewed: "Nov 9, 2026",
    sections: [
      { id: "before", heading: "Before you start", paragraphs: ["Only workspace owners and admins can invite people. Members can request an invite, and an admin approves it from Settings, then Members.", "Each invite uses a seat on paid plans. Guests do not use a seat and can only see the projects you share with them."] },
      { id: "email", heading: "Invite by email", paragraphs: ["Invites expire after 7 days. You can resend or revoke a pending invite at any time."], steps: ["Open Settings, then Members.", "Select Invite people and enter one or more email addresses.", "Choose a role for everyone on the list.", "Select Send invites."] },
      { id: "link", heading: "Share an invite link", paragraphs: ["An invite link lets anyone with an allowed email domain join as a member. Turn on the link under Settings, then Members, then Invite link, and add your company domain.", "Reset the link if it was shared somewhere it should not be. The old link stops working right away."] },
      { id: "roles", heading: "Choose the right role", paragraphs: ["Owners manage billing and can delete the workspace. Admins manage members and settings. Members create and edit projects. Guests only see what is shared with them.", "You can change someone's role later from the Members list."] },
    ],
  },
  {
    id: "import-csv", title: "Import projects from a CSV file", categoryId: "start", summary: "Bring tasks, owners, and due dates over from a spreadsheet or another tool.", updated: "Nov 11, 2026", minutes: 4,
    status: "review", views: 640, votes: { up: 31, down: 9 }, author: daniel,
    sections: [
      { id: "prepare", heading: "Prepare your file", paragraphs: ["Use one row per task. Fernway reads the columns Title, Status, Assignee, Due date, and Project. Other columns become custom fields.", "Dates work as 2026-11-30 or Nov 30, 2026. Assignees are matched by email."] },
      { id: "upload", heading: "Upload and map columns", paragraphs: ["Open Settings, then Import, and drop your file. Check how each column is mapped, then select Import tasks."], steps: ["Drop a CSV file up to 20 MB.", "Match each column to a Fernway field.", "Preview the first 10 rows.", "Select Import tasks."] },
    ],
  },
  {
    id: "keyboard-shortcuts", title: "Keyboard shortcuts", categoryId: "start", summary: "Move around Fernway and create work without leaving the keyboard.", updated: "Sep 30, 2026", minutes: 2,
    status: "published", views: 1980, votes: { up: 140, down: 4 }, author: jordan, reviewed: "Sep 30, 2026",
    sections: [
      { id: "navigate", heading: "Navigate", paragraphs: ["Press Command K to search everything. Press G then I to open your inbox, and G then P for projects."] },
      { id: "create", heading: "Create and edit", paragraphs: ["Press C to create a task anywhere. Press E to edit the selected task and Command Enter to save."] },
    ],
  },
  {
    id: "update-payment", title: "Update your payment method", categoryId: "billing", summary: "Change the card on file or switch to invoice billing for annual plans.", updated: "Oct 21, 2026", minutes: 2,
    status: "published", views: 2410, votes: { up: 170, down: 18 }, author: sofia, reviewed: "Oct 21, 2026",
    sections: [
      { id: "card", heading: "Change the card on file", paragraphs: ["Your new card is charged from the next billing date. We never store full card numbers."], steps: ["Open Settings, then Billing.", "Select Update next to your current card.", "Enter the new card details and select Save."] },
      { id: "invoice", heading: "Pay by invoice", paragraphs: ["Annual plans with 20 seats or more can pay by bank transfer. Contact us from this page and we will switch your workspace to invoice billing within one business day."] },
      { id: "failed", heading: "If a payment fails", paragraphs: ["We retry a failed payment three times over 10 days and email the billing contact each time. Your workspace stays fully available while we retry."] },
    ],
  },
  {
    id: "download-invoices", title: "Download invoices and receipts", categoryId: "billing", summary: "Find every invoice in one place and add your company details.", updated: "Nov 3, 2026", minutes: 2, popular: true,
    status: "published", views: 3360, votes: { up: 251, down: 12 }, author: sofia, reviewed: "Nov 3, 2026",
    sections: [
      { id: "find", heading: "Find your invoices", paragraphs: ["Every invoice is listed under Settings, then Billing, then Invoices. Select Download to save a PDF, or Download all for a zip of the year."] },
      { id: "details", heading: "Add company details", paragraphs: ["Add your legal company name, address, and VAT number under Billing details. They appear on every invoice from then on.", "Need a purchase order number on your invoices? Add it under Billing details, then Reference."] },
    ],
  },
  {
    id: "change-plan", title: "Change or cancel your plan", categoryId: "billing", summary: "Move between Starter, Business, and Enterprise, or cancel at the end of a term.", updated: "Sep 12, 2026", minutes: 3,
    status: "published", views: 2790, votes: { up: 168, down: 41 }, author: sofia, reviewed: "Sep 12, 2026",
    sections: [
      { id: "upgrade", heading: "Upgrade", paragraphs: ["Upgrades apply right away. We charge the difference for the rest of your billing period."] },
      { id: "downgrade", heading: "Downgrade", paragraphs: ["Downgrades apply at the end of your billing period. Features from the higher plan stay on until then."] },
      { id: "cancel", heading: "Cancel", paragraphs: ["Open Settings, then Billing, and select Cancel plan. Your workspace becomes read only at the end of the term and is kept for 90 days."] },
    ],
  },
  {
    id: "tax-id", title: "Add a VAT or tax ID", categoryId: "billing", summary: "Show your tax ID on invoices and apply reverse charge where it applies.", updated: "Nov 12, 2026", minutes: 2,
    status: "draft", views: 0, votes: { up: 0, down: 0 }, author: jordan,
    sections: [
      { id: "add", heading: "Add your tax ID", paragraphs: ["Open Settings, then Billing details, and enter your VAT or tax ID. We check EU VAT numbers against VIES before saving."] },
    ],
  },
  {
    id: "roles", title: "Roles and permissions", categoryId: "team", summary: "What owners, admins, members, and guests can do.", updated: "Oct 14, 2026", minutes: 4,
    status: "published", views: 2205, votes: { up: 160, down: 20 }, author: hannah, reviewed: "Oct 14, 2026",
    sections: [
      { id: "overview", heading: "Overview", paragraphs: ["Every person in a workspace has one role. Roles decide who can manage billing, invite people, and change settings."] },
      { id: "admins", heading: "Owners and admins", paragraphs: ["Owners can do everything, including billing and deleting the workspace. Admins manage members, integrations, and security settings."] },
      { id: "guests", heading: "Guests", paragraphs: ["Guests are ideal for clients and contractors. They only see the projects you share with them and cannot browse the rest of the workspace."] },
    ],
  },
  {
    id: "guest-access", title: "Share a project with guests", categoryId: "team", summary: "Give clients and contractors access to one project without a paid seat.", updated: "Oct 30, 2026", minutes: 2,
    status: "published", views: 1460, votes: { up: 98, down: 6 }, author: hannah, reviewed: "Oct 30, 2026",
    sections: [
      { id: "share", heading: "Invite a guest", paragraphs: ["Open the project, select Share, and enter the guest's email. They can comment and edit tasks in that project only."] },
      { id: "remove", heading: "Remove access", paragraphs: ["Select Share again and choose Remove next to the guest. They lose access right away."] },
    ],
  },
  {
    id: "transfer-ownership", title: "Transfer workspace ownership", categoryId: "team", summary: "Hand the workspace to someone else before you leave the company.", updated: "Nov 10, 2026", minutes: 2,
    status: "review", views: 380, votes: { up: 20, down: 5 }, author: jordan,
    sections: [
      { id: "transfer", heading: "Make someone else the owner", paragraphs: ["Only the current owner can transfer ownership. Open Settings, then Members, choose an admin, and select Make owner. You become an admin."] },
    ],
  },
  {
    id: "connect-slack", title: "Connect Slack", categoryId: "integrations", summary: "Get project updates in a channel and create tasks from messages.", updated: "Nov 6, 2026", minutes: 4, popular: true,
    status: "published", views: 3940, votes: { up: 290, down: 26 }, author: daniel, reviewed: "Nov 6, 2026", brand: "slack",
    sections: [
      { id: "install", heading: "Install the app", paragraphs: ["Open Settings, then Integrations, and select Connect next to Slack. Sign in to Slack and choose the workspace to connect."] },
      { id: "channels", heading: "Send updates to a channel", paragraphs: ["In any project, open the menu and select Notifications. Pick a channel and the events you want to post, such as new tasks, comments, and status changes."] },
      { id: "tasks", heading: "Create tasks from messages", paragraphs: ["Hover a Slack message, open More actions, and select Create task. The message and a link back to it are added to the task."] },
    ],
  },
  {
    id: "github", title: "Link GitHub pull requests", categoryId: "integrations", summary: "Show pull request status on tasks and close them when code merges.", updated: "Oct 25, 2026", minutes: 3,
    status: "published", views: 2650, votes: { up: 201, down: 9 }, author: daniel, reviewed: "Oct 25, 2026", brand: "github",
    sections: [
      { id: "connect", heading: "Connect a repository", paragraphs: ["Select Connect next to GitHub, install the Fernway app on your organization, and pick the repositories to share."] },
      { id: "link", heading: "Link a pull request", paragraphs: ["Add the task key, like WEB-214, to a branch name or pull request title. The task shows the pull request and its checks, and moves to Done when it merges."] },
    ],
  },
  {
    id: "google-drive", title: "Attach files from Google Drive", categoryId: "integrations", summary: "Pick Drive files on any task and preview them without downloading.", updated: "Sep 18, 2026", minutes: 2,
    status: "published", views: 1720, votes: { up: 104, down: 15 }, author: daniel, reviewed: "Sep 18, 2026", brand: "google",
    sections: [
      { id: "connect", heading: "Connect Drive", paragraphs: ["Select Attach on a task, choose Google Drive, and sign in with your Google account. Fernway only sees the files you pick."] },
      { id: "access", heading: "File access", paragraphs: ["Teammates need access to the file in Drive to open it. Fernway shows a request access link when they do not."] },
    ],
  },
  {
    id: "microsoft-teams", title: "Get updates in Microsoft Teams", categoryId: "integrations", summary: "Post project updates to a Teams channel and get a daily digest.", updated: "Nov 11, 2026", minutes: 3,
    status: "draft", views: 0, votes: { up: 0, down: 0 }, author: jordan, brand: "microsoft",
    sections: [
      { id: "install", heading: "Add the app", paragraphs: ["Find Fernway in the Teams app store and select Add. Sign in with your Fernway account to connect."] },
    ],
  },
  {
    id: "sso", title: "Set up single sign-on with SAML", categoryId: "security", summary: "Let your team sign in with Okta, Microsoft Entra ID, or Google Workspace.", updated: "Nov 4, 2026", minutes: 6, popular: true,
    status: "published", views: 2980, votes: { up: 230, down: 21 }, author: sofia, reviewed: "Nov 4, 2026", visibility: "customers",
    sections: [
      { id: "requirements", heading: "Requirements", paragraphs: ["Single sign-on is available on the Business and Enterprise plans. You need to be a workspace owner and an admin in your identity provider.", "Verify your email domain first, under Settings, then Security, then Domains."] },
      { id: "configure", heading: "Configure your identity provider", paragraphs: ["Create a new SAML application in your identity provider and paste the values from Settings, then Security, then Single sign-on."], steps: ["Copy the ACS URL and Entity ID from Fernway.", "Paste them into a new SAML app in your provider.", "Map the email attribute to the user's primary email.", "Download the metadata XML from your provider."] },
      { id: "connect", heading: "Connect Fernway", paragraphs: ["Upload the metadata XML in Fernway and select Test connection. You will be asked to sign in through your provider once.", "When the test passes, choose whether single sign-on is optional or required for everyone on your domain."] },
      { id: "enforce", heading: "Enforce sign-in", paragraphs: ["When single sign-on is required, people with a verified domain email can only sign in through your provider. Owners keep a backup password so you never lock yourself out."] },
    ],
  },
  {
    id: "two-factor", title: "Turn on two-factor authentication", categoryId: "security", summary: "Protect your account with an authenticator app or a security key.", updated: "Oct 8, 2026", minutes: 3,
    status: "published", views: 2140, votes: { up: 176, down: 7 }, author: jordan, reviewed: "Oct 8, 2026",
    sections: [
      { id: "app", heading: "Use an authenticator app", paragraphs: ["Open Account, then Security, and select Turn on two-factor. Scan the code with your authenticator app and enter the six digit code it shows."] },
      { id: "key", heading: "Add a security key", paragraphs: ["Select Add security key and touch your key when your browser asks. You can register up to five keys."] },
      { id: "backup", heading: "Save your backup codes", paragraphs: ["Store your backup codes somewhere safe. Each code works once if you lose access to your phone."] },
    ],
  },
  {
    id: "export-data", title: "Export your workspace data", categoryId: "security", summary: "Download every project, task, and comment as JSON or CSV.", updated: "Sep 22, 2026", minutes: 2,
    status: "published", views: 1310, votes: { up: 88, down: 11 }, author: sofia, reviewed: "Sep 22, 2026",
    sections: [
      { id: "export", heading: "Start an export", paragraphs: ["Owners can export from Settings, then Security, then Export. We email a download link when the export is ready, usually within 15 minutes."] },
    ],
  },
  {
    id: "sync-issues", title: "Changes are not syncing", categoryId: "troubleshooting", summary: "What to check when edits do not appear for your teammates.", updated: "Nov 8, 2026", minutes: 3, popular: true,
    status: "published", views: 3580, votes: { up: 240, down: 52 }, author: jordan, reviewed: "Nov 8, 2026",
    sections: [
      { id: "status", heading: "Check the connection", paragraphs: ["A small cloud icon in the sidebar shows your sync status. If it shows a slash, you are offline and changes are saved locally until you reconnect."] },
      { id: "refresh", heading: "Refresh and sign in again", paragraphs: ["Reload the page. If changes still do not appear, sign out and sign back in to refresh your session."] },
      { id: "network", heading: "Firewalls and extensions", paragraphs: ["Ad blockers, privacy extensions, and some office firewalls block the sync connection. Allow fernway.app and sync.fernway.app, or try a private window to confirm."] },
    ],
  },
  {
    id: "reset-password", title: "Reset your password", categoryId: "troubleshooting", summary: "Get back into your account when you cannot sign in.", updated: "Aug 30, 2026", minutes: 1, popular: true,
    status: "published", views: 5120, votes: { up: 410, down: 31 }, author: jordan, reviewed: "Aug 30, 2026",
    sections: [
      { id: "reset", heading: "Send a reset link", paragraphs: ["On the sign-in page select Forgot password and enter your email. The link is valid for 30 minutes."] },
      { id: "sso", heading: "Signing in with single sign-on", paragraphs: ["If your company uses single sign-on, reset your password with your identity provider instead."] },
    ],
  },
  {
    id: "notifications-missing", title: "Notifications are not arriving", categoryId: "troubleshooting", summary: "Check your notification settings, email filters, and quiet hours.", updated: "Nov 12, 2026", minutes: 2,
    status: "review", views: 220, votes: { up: 9, down: 6 }, author: jordan,
    sections: [
      { id: "settings", heading: "Check your settings", paragraphs: ["Open Account, then Notifications, and make sure the events you care about are on for email or desktop."] },
      { id: "quiet", heading: "Quiet hours", paragraphs: ["Quiet hours hold notifications until the morning. Turn them off or change the hours under Account, then Notifications."] },
    ],
  },
];

export const sampleSearches: HelpSearchQuery[] = [
  { query: "reset password", count: 1284, clickRate: .86, articleId: "reset-password" },
  { query: "invoice", count: 962, clickRate: .81, articleId: "download-invoices" },
  { query: "slack", count: 744, clickRate: .78, articleId: "connect-slack" },
  { query: "sso", count: 618, clickRate: .74, articleId: "sso" },
  { query: "cancel subscription", count: 540, clickRate: .52, articleId: "change-plan" },
  { query: "offline", count: 402, clickRate: .63, articleId: "sync-issues" },
  { query: "guest", count: 361, clickRate: .7, articleId: "guest-access" },
  { query: "github", count: 298, clickRate: .83, articleId: "github" },
];

export const sampleMissedSearches: HelpMissedSearch[] = [
  { query: "dark mode", count: 86, last: "2 hours ago" },
  { query: "zapier", count: 64, last: "5 hours ago" },
  { query: "audit log", count: 41, last: "Yesterday" },
  { query: "custom domain", count: 37, last: "Yesterday" },
  { query: "api rate limit", count: 22, last: "Nov 10" },
];

export const sampleFeedback: HelpFeedbackItem[] = [
  { id: "f1", articleId: "change-plan", helpful: false, comment: "I couldn't find where to pause instead of cancel. Is that possible on annual plans?", name: "Ava Mitchell", company: "Lumen Labs", avatar: avatar("ava-mitchell"), date: "Today, 9:41" },
  { id: "f2", articleId: "sync-issues", helpful: false, comment: "Our office firewall blocks the sync connection. Which domains do we need to allow?", name: "Chloe Nguyen", company: "Parcel & Co", avatar: avatar("chloe-nguyen"), date: "Today, 8:12" },
  { id: "f3", articleId: "connect-slack", helpful: true, comment: "Creating tasks from messages saved us a lot of copy and paste.", name: "Tyler Hayes", company: "Brightside", avatar: avatar("tyler-hayes"), date: "Yesterday, 16:20" },
  { id: "f4", articleId: "download-invoices", helpful: false, comment: "Invoices don't show our PO number. Finance needs it on every PDF.", name: "Andre Williams", company: "Halden Freight", avatar: avatar("andre-williams"), date: "Yesterday, 11:05" },
  { id: "f5", articleId: "sso", helpful: false, comment: "Steps for Entra ID would help, the screenshots only show Okta.", name: "Ryan Sullivan", company: "Copperline", avatar: avatar("ryan-sullivan"), date: "Nov 10, 14:48" },
  { id: "f6", articleId: "invite-teammates", helpful: true, comment: "Clear and short. Found the invite link setting right away.", name: "Emma Collins", company: "Ashgrove", avatar: avatar("emma-collins"), date: "Nov 10, 10:02" },
  { id: "f7", articleId: "reset-password", helpful: false, comment: "The reset link expired before I got to it. 30 minutes is short.", name: "Mateo Alvarez", company: "Orbit Health", avatar: avatar("mateo-alvarez"), date: "Nov 9, 19:33", resolved: true },
  { id: "f8", articleId: "github", helpful: true, comment: "The branch naming tip was exactly what I needed.", name: "Olivia Bennett", company: "Quarry", avatar: avatar("olivia-bennett"), date: "Nov 8, 15:17", resolved: true },
];
