import { avatar } from "../../lib/media";

/** Sample requests for the feedback board block. Replace with requests from your feedback store. */

export type FeedbackStatus = "review" | "planned" | "progress" | "done";

export interface FeedbackAuthor { name: string; avatar?: string }
export interface FeedbackComment { id: string; author: FeedbackAuthor; text: string; at: string; team?: boolean }

export interface FeedbackRequest {
  id: string;
  title: string;
  details: string;
  status: FeedbackStatus;
  category: string;
  votes: number;
  /** Whether the current visitor has voted. */
  voted?: boolean;
  author: FeedbackAuthor;
  /** Display time, such as "2d ago". */
  at: string;
  /** Sort key for the newest sort. Higher is newer. */
  created: number;
  comments: FeedbackComment[];
}

export const sampleStatuses: { id: FeedbackStatus; name: string }[] = [
  { id: "review", name: "Under review" },
  { id: "planned", name: "Planned" },
  { id: "progress", name: "In progress" },
  { id: "done", name: "Complete" },
];

export const sampleCategories = ["Feature", "Integration", "Improvement"];

const emma = { name: "Emma Collins", avatar: avatar("emma-collins") };
const marcus = { name: "Marcus Johnson", avatar: avatar("marcus-johnson") };
const chloe = { name: "Chloe Nguyen", avatar: avatar("chloe-nguyen") };
const mateo = { name: "Mateo Alvarez", avatar: avatar("mateo-alvarez") };
const ava = { name: "Ava Mitchell", avatar: avatar("ava-mitchell") };
const jordan = { name: "Jordan Reyes", avatar: avatar("jordan-reyes") };
const team = { name: "Olivia Bennett", avatar: avatar("olivia-bennett") };

export const sampleRequests: FeedbackRequest[] = [
  {
    id: "f1", title: "Export reports to Google Sheets", details: "We rebuild the weekly report by hand every Monday. A scheduled export to a sheet would save our ops team an hour a week.", status: "planned", category: "Integration", votes: 248, author: marcus, at: "3w ago", created: 3,
    comments: [
      { id: "c1", author: chloe, text: "Same for us. A daily schedule would be even better.", at: "2w ago" },
      { id: "c2", author: team, text: "Planned for next quarter. We will start with a daily and weekly schedule.", at: "1w ago", team: true },
    ],
  },
  {
    id: "f2", title: "Keyboard shortcut to switch workspaces", details: "Cmd plus a number to jump between workspaces, like browser tabs.", status: "progress", category: "Improvement", votes: 191, author: mateo, at: "1mo ago", created: 1,
    comments: [{ id: "c3", author: team, text: "In beta now. Turn it on under Settings, Labs.", at: "4d ago", team: true }],
  },
  {
    id: "f3", title: "Two factor authentication with passkeys", details: "Let us use passkeys as a second factor instead of codes from an app.", status: "review", category: "Feature", votes: 164, author: ava, at: "5d ago", created: 8,
    comments: [{ id: "c4", author: jordan, text: "Our security team asked for this during the last audit.", at: "3d ago" }],
  },
  {
    id: "f4", title: "Bulk edit tags from the table view", details: "Select several rows and add or remove a tag in one go.", status: "review", category: "Improvement", votes: 97, author: emma, at: "2d ago", created: 9, comments: [],
  },
  {
    id: "f5", title: "Zapier trigger for new comments", details: "A trigger that fires when someone comments, so we can route it to Slack channels by project.", status: "done", category: "Integration", votes: 142, author: jordan, at: "2mo ago", created: 0,
    comments: [{ id: "c5", author: team, text: "Shipped. Find it under the Arc app in Zapier.", at: "3w ago", team: true }],
  },
  {
    id: "f6", title: "Dark mode for the mobile app", details: "Follow the system setting on iOS and Android.", status: "planned", category: "Feature", votes: 310, author: chloe, at: "6w ago", created: 2,
    comments: [{ id: "c6", author: marcus, text: "Please also dim images a little at night.", at: "5w ago" }, { id: "c7", author: team, text: "Designs are done. Building after the widgets release.", at: "2w ago", team: true }],
  },
  {
    id: "f7", title: "Custom fields on requests", details: "Add a dropdown or number field to each request, such as plan or seat count.", status: "review", category: "Feature", votes: 58, author: mateo, at: "1d ago", created: 10, comments: [],
  },
];
