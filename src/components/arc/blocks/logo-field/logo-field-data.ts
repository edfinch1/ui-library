/**
 * Sample logos for the logo field. Marks are from Simple Icons (public/block-logos, see its README) in each brand's own color.
 * Brands, figures, quotes and people are illustrative sample content, not real customers or endorsements; portraits come from
 * public/media/people.
 */
export interface LogoFieldCaseStudy {
  /** The headline result, such as "40%". */
  stat: string;
  /** What the stat measures, such as "faster reviews". */
  statLabel: string;
  quote: string;
  person: { name: string; role: string; photo: string };
  /** Link to the full story. */
  href?: string;
}

export interface LogoFieldBrand {
  id: string;
  name: string;
  /** A full color SVG. Leave out and pass `mask` for marks that are black or white, which then draw in the text color. */
  src?: string;
  /** A monochrome SVG drawn in the text color, for brands whose mark is black or white. */
  mask?: string;
  caseStudy?: LogoFieldCaseStudy;
}

const p = (id: string, name: string, role: string) => ({ name, role, photo: `/media/people/${id}.svg` });
const color = (id: string) => `/block-logos/${id}-color.svg`;
const mono = (id: string) => `/block-logos/${id}.svg`;

export const sampleBrands: LogoFieldBrand[] = [
  { id: "figma", name: "Figma", src: color("figma"), caseStudy: { stat: "40%", statLabel: "faster design reviews", quote: "Reviews used to take a week of back and forth. Now they close the same afternoon.", person: p("jasmine-brooks", "Jasmine Brooks", "Design lead") } },
  { id: "linear", name: "Linear", src: color("linear"), caseStudy: { stat: "3x", statLabel: "more releases a month", quote: "We stopped batching releases. Small changes go out the moment they are ready.", person: p("marcus-johnson", "Marcus Johnson", "Frontend engineer") } },
  { id: "notion", name: "Notion", mask: mono("notion"), caseStudy: { stat: "12 hrs", statLabel: "saved per person each month", quote: "The busywork just went away. Nobody chases status updates anymore.", person: p("olivia-bennett", "Olivia Bennett", "Platform engineer") } },
  { id: "slack", name: "Slack", src: color("slack"), caseStudy: { stat: "68%", statLabel: "fewer status meetings", quote: "Half our standups turned into a link. The other half got a lot shorter.", person: p("nathan-cole", "Nathan Cole", "Engineering manager") } },
  { id: "github", name: "GitHub", mask: mono("github"), caseStudy: { stat: "9 min", statLabel: "median time to first review", quote: "Pull requests get eyes on them before the author has switched tabs.", person: p("daniel-kim", "Daniel Kim", "Backend engineer") } },
  { id: "stripe", name: "Stripe", src: color("stripe"), caseStudy: { stat: "$2.1M", statLabel: "recovered in failed payments", quote: "We found revenue we did not know we were losing, in the first week.", person: p("andre-williams", "Andre Williams", "Finance partner") } },
  { id: "vercel", name: "Vercel", mask: mono("vercel"), caseStudy: { stat: "0", statLabel: "missed deploy windows this year", quote: "Every deploy has an owner and a rollback plan before it starts.", person: p("mateo-alvarez", "Mateo Alvarez", "Mobile engineer") } },
  { id: "googledrive", name: "Google Drive", src: color("googledrive"), caseStudy: { stat: "5x", statLabel: "faster file handoffs", quote: "Files land where the work is, so nobody asks where the latest version lives.", person: p("chloe-nguyen", "Chloe Nguyen", "Data analyst") } },
  { id: "airbnb", name: "Airbnb", src: color("airbnb"), caseStudy: { stat: "31%", statLabel: "higher host activation", quote: "New hosts get to their first booking with far fewer questions.", person: p("hannah-walsh", "Hannah Walsh", "Customer success") } },
  { id: "spotify", name: "Spotify", src: color("spotify"), caseStudy: { stat: "2 wks", statLabel: "cut from every launch", quote: "Launch checklists run themselves. We spend the time on the launch instead.", person: p("ava-mitchell", "Ava Mitchell", "Marketing manager") } },
  { id: "shopify", name: "Shopify", src: color("shopify"), caseStudy: { stat: "22%", statLabel: "more repeat orders", quote: "We can finally see which stores come back, and why.", person: p("tyler-hayes", "Tyler Hayes", "Sales lead") } },
  { id: "dropbox", name: "Dropbox", src: color("dropbox"), caseStudy: { stat: "4,000", statLabel: "seats rolled out in a day", quote: "The rollout was a non event, which is the best thing you can say about one.", person: p("diane-foster", "Diane Foster", "Chief operating officer") } },
  { id: "discord", name: "Discord", src: color("discord"), caseStudy: { stat: "54%", statLabel: "faster support replies", quote: "Community questions get answered while people are still in the channel.", person: p("jordan-reyes", "Jordan Reyes", "Support specialist") } },
  { id: "atlassian", name: "Atlassian", src: color("atlassian"), caseStudy: { stat: "18", statLabel: "tools replaced", quote: "We consolidated years of scattered tools into one place people actually open.", person: p("sofia-ramirez", "Sofia Ramirez", "Operations lead") } },
  { id: "asana", name: "Asana", src: color("asana"), caseStudy: { stat: "92%", statLabel: "of projects on time", quote: "Deadlines stopped being a surprise. We see slips a week before they happen.", person: p("emma-collins", "Emma Collins", "Product designer") } },
  { id: "framer", name: "Framer", src: color("framer"), caseStudy: { stat: "6 days", statLabel: "from idea to live page", quote: "Marketing ships pages without waiting on an engineering sprint.", person: p("ryan-sullivan", "Ryan Sullivan", "Account executive") } },
  { id: "supabase", name: "Supabase", src: color("supabase"), caseStudy: { stat: "99.99%", statLabel: "uptime through launch week", quote: "Our biggest launch was also our quietest on call week.", person: p("olivia-bennett", "Olivia Bennett", "Platform engineer") } },
  { id: "webflow", name: "Webflow", src: color("webflow"), caseStudy: { stat: "47%", statLabel: "more trial signups", quote: "Every page tells us what it converts, so we stopped guessing.", person: p("ava-mitchell", "Ava Mitchell", "Marketing manager") } },
  { id: "hubspot", name: "HubSpot", src: color("hubspot"), caseStudy: { stat: "3.2x", statLabel: "pipeline from the same leads", quote: "Sales follows up on the right accounts first, every morning.", person: p("tyler-hayes", "Tyler Hayes", "Sales lead") } },
  { id: "loom", name: "Loom", src: color("loom"), caseStudy: { stat: "1,200", statLabel: "meetings replaced a quarter", quote: "A two minute video beats a thirty minute call for most updates.", person: p("nathan-cole", "Nathan Cole", "Engineering manager") } },
  { id: "duolingo", name: "Duolingo", src: color("duolingo"), caseStudy: { stat: "15%", statLabel: "better week one retention", quote: "We test onboarding changes every week and keep only what works.", person: p("chloe-nguyen", "Chloe Nguyen", "Data analyst") } },
  { id: "cloudflare", name: "Cloudflare", src: color("cloudflare"), caseStudy: { stat: "80 ms", statLabel: "faster pages worldwide", quote: "Customers far from our servers stopped noticing the distance.", person: p("daniel-kim", "Daniel Kim", "Backend engineer") } },
  { id: "raycast", name: "Raycast", src: color("raycast"), caseStudy: { stat: "600", statLabel: "shortcuts shared across teams", quote: "The fastest way to do anything is now the shared way to do it.", person: p("mateo-alvarez", "Mateo Alvarez", "Mobile engineer") } },
  { id: "pinterest", name: "Pinterest", src: color("pinterest"), caseStudy: { stat: "36%", statLabel: "less time in approvals", quote: "Creative gets approved in the tool where it is made.", person: p("jasmine-brooks", "Jasmine Brooks", "Design lead") } },
];
