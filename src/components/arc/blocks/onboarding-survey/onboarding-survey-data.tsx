import type { ReactNode } from "react";
import { Building, Building2, Code, Compass, LayoutTemplate, Megaphone, PenTool, User, UserPlus, Users } from "lucide-react";
import { GitHubMark, LinearMark } from "./onboarding-survey-marks";

export interface OnboardingSurveyOption {
  /** Stored in the answers object. */
  value: string;
  label: string;
  /** One short line under the label. */
  description?: string;
  /** A 16px icon or brand mark. */
  icon?: ReactNode;
}

export interface OnboardingSurveyQuestion {
  id: string;
  title: string;
  /** One line under the title saying why you ask. */
  description?: string;
  /** Short name for the summary row on the final step, for example "Role". Falls back to the title. */
  label?: string;
  /** Two to four options read best; keys 1 to 9 pick them. */
  options: OnboardingSurveyOption[];
}

/** Question id to chosen option value. Skipped questions are absent. */
export type OnboardingSurveyAnswers = Record<string, string>;

const icon = (Icon: typeof User) => <Icon size={16} strokeWidth={1.75} aria-hidden="true" />;

export const onboardingSurveySampleQuestions: OnboardingSurveyQuestion[] = [
  {
    id: "role",
    label: "Role",
    title: "What's your role?",
    description: "We'll set up views and defaults for how you work.",
    options: [
      { value: "engineering", label: "Engineering", description: "Ship features and review code", icon: icon(Code) },
      { value: "design", label: "Design", description: "Specs, reviews and handoff", icon: icon(PenTool) },
      { value: "product", label: "Product", description: "Roadmaps and planning", icon: icon(Compass) },
      { value: "marketing", label: "Marketing", description: "Launches and campaigns", icon: icon(Megaphone) },
    ],
  },
  {
    id: "team",
    label: "Team size",
    title: "How big is your team?",
    description: "We'll size your workspace and seats to match.",
    options: [
      { value: "solo", label: "Just me", description: "Trying it out on my own", icon: icon(User) },
      { value: "small", label: "2 to 10", description: "One small, fast team", icon: icon(Users) },
      { value: "medium", label: "11 to 50", description: "A few teams, one workspace", icon: icon(Building) },
      { value: "large", label: "51 or more", description: "Many teams and departments", icon: icon(Building2) },
    ],
  },
  {
    id: "first",
    label: "First up",
    title: "What do you want to do first?",
    description: "We'll open your workspace right where you need it.",
    options: [
      { value: "linear", label: "Import from Linear", description: "Bring issues, cycles and labels", icon: <LinearMark /> },
      { value: "github", label: "Connect GitHub", description: "Link repos and pull requests", icon: <GitHubMark /> },
      { value: "invite", label: "Invite your team", description: "Send invites by email", icon: icon(UserPlus) },
      { value: "template", label: "Start from a template", description: "Sprint, roadmap or bug triage", icon: icon(LayoutTemplate) },
    ],
  },
];

const teamStep: Record<string, string> = {
  solo: "Setting up a personal workspace",
  small: "Adding seats for a team of 10",
  medium: "Adding seats for a team of 50",
  large: "Preparing team spaces and roles",
};

const firstStep: Record<string, string> = {
  linear: "Preparing your Linear import",
  github: "Getting GitHub ready to connect",
  invite: "Drafting your team invite",
  template: "Loading starter templates",
};

/** Checklist for the sample questions. Custom questions fall back to three generic steps. */
export function onboardingSurveySampleSteps(answers: OnboardingSurveyAnswers, questions: OnboardingSurveyQuestion[]): string[] {
  if (questions !== onboardingSurveySampleQuestions) return ["Saving your answers", "Setting up your workspace", "Applying your preferences"];
  const role = questions[0].options.find(option => option.value === answers.role)?.label;
  return [
    role ? `Creating ${role} views` : "Creating your views",
    teamStep[answers.team] ?? "Setting up your workspace",
    firstStep[answers.first] ?? "Preparing your home screen",
    "Applying your preferences",
  ];
}
