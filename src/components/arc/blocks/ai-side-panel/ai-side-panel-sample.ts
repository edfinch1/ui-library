/** Types, the sample spec page and the scripted assistant for the AI side panel. Replace the script with your model through `respond`. */

export type PageBlock =
  | { id: string; kind: "heading"; text: string }
  | { id: string; kind: "paragraph"; label: string; text: string }
  | { id: string; kind: "table"; label: string; columns: string[]; rows: string[][] };

export interface PanelPage {
  title: string;
  /** One quiet line under the title, such as the kind of document, its owner and the last edit. */
  meta?: string;
  blocks: PageBlock[];
}

/** Text the reader selected in the page and added as context. */
export interface PanelSelection { blockId: string; label: string; text: string }

/** A change the assistant proposes: the block it replaces and the block after the change. */
export interface ProposedChange { blockId: string; after: PageBlock }

/** A change that was applied, with the block it replaced so it can be undone. */
export interface AppliedChange extends ProposedChange { before: PageBlock }

export interface PanelRequest {
  prompt: string;
  page: PanelPage;
  selection?: PanelSelection;
  /** Aborted when the reader presses Stop or closes the thread. */
  signal: AbortSignal;
}

export interface PanelReply {
  /** The answer. A string streams at a steady pace; an async iterable of text deltas streams as it arrives. */
  text: string | AsyncIterable<string>;
  /** An edit to propose. It shows as a word diff with Apply and Discard. */
  change?: ProposedChange;
}

export type RespondHook = (request: PanelRequest) => PanelReply | Promise<PanelReply>;

export const blockLabel = (block: PageBlock) => block.kind === "heading" ? block.text : block.label;
export const findBlock = (page: PanelPage, id: string) => page.blocks.find(block => block.id === id);
export const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export const samplePage: PanelPage = {
  title: "Team workspaces",
  meta: "Product spec · Maya Chen · Edited Oct 18",
  blocks: [
    { id: "intro", kind: "paragraph", label: "Intro", text: "Team workspaces are a new feature that will make it possible for people who work together to share their projects, files and billing in one single place, so that they no longer need to forward invoices around or invite each other to every project one at a time." },
    { id: "goals-heading", kind: "heading", text: "Goals" },
    { id: "goals", kind: "paragraph", label: "Goals", text: "Cut the time it takes to invite a team from six minutes to under one. Move 30% of paid solo accounts to a team plan by the end of March 2027." },
    { id: "pricing-heading", kind: "heading", text: "Pricing" },
    { id: "pricing", kind: "paragraph", label: "Pricing", text: "Per seat, billed monthly. Admins add or remove seats at any time and changes are prorated on the next invoice." },
    { id: "pricing-table", kind: "table", label: "Pricing table", columns: ["Plan", "Seats", "Monthly"], rows: [["Starter", "Up to 5", "$12"], ["Team", "Up to 50", "$24"], ["Business", "Unlimited", "$36"]] },
  ],
};

export const sampleSuggestions = ["Summarize this page", "Tighten the intro", "Add an annual price column"];

const TIGHT_INTRO = "Team workspaces let people share projects, files and billing in one place, without forwarding invoices or inviting each other project by project.";

const price = (value: string) => Number(value.replace(/[^0-9.]/g, ""));
const money = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const id = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(id); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

/**
 * The preview's assistant. It reads the page it is given, so answers stay true after edits, and it proposes real changes for the
 * intro and the pricing table. The first free form question it cannot answer fails once, so the error state and Retry can be tried.
 */
export function createScriptedResponder(): RespondHook {
  let failed = false;
  return async ({ prompt, page, selection, signal }) => {
    await wait(650, signal);
    const q = prompt.toLowerCase();
    const table = page.blocks.find((block): block is Extract<PageBlock, { kind: "table" }> => block.kind === "table");
    const monthly = table ? table.columns.indexOf("Monthly") : -1;
    const prices = table && monthly >= 0 ? table.rows.map(row => price(row[monthly])) : [];

    if (/summar|tl;?dr|overview/.test(q)) {
      const range = prices.length ? ` Pricing is per seat, from ${money(Math.min(...prices))} on ${table!.rows[0][0]} to ${money(Math.max(...prices))} on ${table!.rows[table!.rows.length - 1][0]}${table!.columns.includes("Annual") ? ", with two months free when billed annually" : ", billed monthly"}.` : "";
      return { text: `Team workspaces let people share projects, files and billing in one place.\n\nThe spec sets two goals: invite a team in under a minute, and move 30% of paid solo accounts to a team plan by March 2027.${range}` };
    }

    if (/tighten|shorten|shorter|intro/.test(q)) {
      const intro = findBlock(page, "intro");
      if (!intro || intro.kind !== "paragraph") return { text: "This page has no intro to tighten." };
      if (intro.text === TIGHT_INTRO) return { text: "The intro is already tight at 22 words. Each clause carries one idea, so I would leave it as it is." };
      return {
        text: `Here is a tighter intro. It keeps what teams share and the two chores it removes, and goes from ${wordCount(intro.text)} words to ${wordCount(TIGHT_INTRO)}.`,
        change: { blockId: "intro", after: { ...intro, text: TIGHT_INTRO } },
      };
    }

    if (/annual|yearly|year/.test(q)) {
      if (!table || monthly < 0) return { text: "I could not find a pricing table with a monthly column on this page." };
      if (table.columns.includes("Annual")) return { text: "The pricing table already has an annual column." };
      const annual = prices.map(value => money(Math.round(value * 10 / 12 * 100) / 100));
      return {
        text: `I added an annual column at two months free, shown per seat per month. ${table.rows[table.rows.length - 1][0]} comes to ${annual[annual.length - 1]}, or ${money(price(annual[annual.length - 1]) * 12)} a seat each year.`,
        change: { blockId: table.id, after: { ...table, columns: [...table.columns, "Annual"], rows: table.rows.map((row, index) => [...row, annual[index]]) } },
      };
    }

    if (selection) {
      const quote = selection.text.length > 60 ? `${selection.text.slice(0, 57).trimEnd()}...` : selection.text;
      if (table && selection.blockId === table.id) return { text: `The pricing table lists ${table.rows.length} per seat plans, from ${money(Math.min(...prices))} to ${money(Math.max(...prices))} a month. ${table.rows[table.rows.length - 1][0]} is the only plan without a seat cap, so the step up from ${table.rows[1]?.[0] ?? "Team"} is mostly about team size.` };
      if (selection.blockId === "goals") return { text: "Both goals are measurable: invite time drops from six minutes to under one, and 30% of paid solo accounts move to a team plan by March 2027. Neither names an owner yet, which is worth adding before review." };
      return { text: `"${quote}" is from the ${selection.label.toLowerCase()}. I can tighten it, explain it or turn it into a list. Ask for one of those and I will propose the edit.` };
    }

    if (!failed) {
      failed = true;
      throw new Error("Simulated network error");
    }
    return { text: "I can summarize this page, tighten the intro or add an annual price column. Select any text in the page to ask about that part." };
  };
}
