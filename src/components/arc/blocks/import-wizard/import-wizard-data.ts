/** Fields, matching rules, and a sample file for the import wizard. Replace targets and validators with your own schema. */

export type TargetId = "name" | "email" | "company" | "role" | "phone" | "country" | "plan";
export interface ImportTarget {
  id: TargetId;
  label: string;
  required?: boolean;
  /** Normalized header names that match exactly. */
  exact: string[];
  /** Normalized header names that are likely this field. */
  synonyms: string[];
  /** Returns an error message, or nothing when the value is valid. */
  validate: (value: string) => string | undefined;
  /** Returns a cleaned value when a formatting fix is safe, or nothing. */
  fix?: (value: string) => string | undefined;
  /** Share of sample values that look like this field, from 0 to 1. */
  sniff?: (values: string[]) => number;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/;
const countryNames = ["United States", "United Kingdom", "Germany", "France", "Spain", "Italy", "Japan", "Canada", "Australia", "Switzerland", "Netherlands", "Brazil", "India", "Portugal", "Sweden"];
const countryAliases: Record<string, string> = { usa: "United States", us: "United States", "u.s.": "United States", uk: "United Kingdom", "u.k.": "United Kingdom", gb: "United Kingdom", de: "Germany", deutschland: "Germany", ch: "Switzerland" };
const plans = ["Free", "Pro", "Business"];

export const targets: ImportTarget[] = [
  { id: "name", label: "Full name", required: true, exact: ["fullname", "name"], synonyms: ["contact", "contactname", "person"], validate: v => v.trim() ? undefined : "Name is missing" },
  {
    id: "email", label: "Email", required: true, exact: ["email", "emailaddress"], synonyms: ["mail", "workemail"],
    validate: v => !v.trim() ? "Email is missing" : EMAIL.test(v) ? undefined : EMAIL.test(v.trim().toLowerCase()) ? "Has spaces or capitals" : "Not a valid email",
    fix: v => { const clean = v.trim().toLowerCase(); return clean !== v && EMAIL.test(clean) ? clean : undefined; },
    sniff: values => values.filter(v => v.includes("@")).length / Math.max(1, values.length),
  },
  { id: "company", label: "Company", exact: ["company", "companyname"], synonyms: ["org", "organization", "account"], validate: () => undefined },
  { id: "role", label: "Job title", exact: ["jobtitle", "role"], synonyms: ["position"], validate: () => undefined },
  {
    id: "phone", label: "Phone", exact: ["phone", "phonenumber"], synonyms: ["mobile", "tel", "cell"],
    validate: v => { if (!v.trim()) return undefined; const digits = v.replace(/\D/g, ""); return /[a-z]/i.test(v) || digits.length < 7 || digits.length > 15 ? "Not a phone number" : undefined; },
    sniff: values => values.filter(v => /^[+\d\s().-]{7,}$/.test(v)).length / Math.max(1, values.length),
  },
  {
    id: "country", label: "Country", exact: ["country"], synonyms: ["countryname", "location", "region"],
    validate: v => !v.trim() || countryNames.includes(v) ? undefined : countryAliases[v.trim().toLowerCase()] ? "Use the full country name" : "Unknown country",
    fix: v => countryAliases[v.trim().toLowerCase()],
  },
  {
    id: "plan", label: "Plan", exact: ["plan"], synonyms: ["tier", "subscription", "plantier"],
    validate: v => !v.trim() || plans.includes(v) ? undefined : plans.some(p => p.toLowerCase() === v.trim().toLowerCase()) ? "Plan names are capitalized" : "Use Free, Pro, or Business",
    fix: v => { const match = plans.find(p => p.toLowerCase() === v.trim().toLowerCase()); return match && match !== v ? match : undefined; },
  },
];

/** Emails that already exist in the workspace; matching rows update instead of create. */
export const existingEmails = new Set(["olivia@lumen.io", "d.kim@parcel.dev", "ava@brightline.co", "nathan@kestrel.ai"]);

export const sampleFileName = "contacts-september.csv";
export const sampleCsv = `Name,E-mail address,Org,Title,Mobile,Country,Plan tier,Notes
Emma Collins,emma@northwind.studio,Northwind Studio,Product designer,+49 30 1234 5678,Germany,Business,Renewal in March
Olivia Bennett,olivia@lumen.io,Lumen,Platform engineer,+1 415 555 0142,United States,Pro,
Priya Shah,priya.shah@@lumen.io,Lumen,Data lead,+1 415 555 0178,United States,Pro,Asked about SSO
Daniel Kim,d.kim@parcel.dev,Parcel,Backend engineer,+81 3 5550 0199,Japan,Free,
Sofia Ramirez,sofia@alto.es,Alto,Operations lead,+34 91 555 0101,Spain,Pro,
Ryan Sullivan,ryan@fieldwork.io,Fieldwork,Account executive,+1 646 555 0110,United States,Business,Champion
Marco Rossi, Marco.Rossi@Fieldwork.IT ,Fieldwork,Sales engineer,+39 02 555 0133,Italy,Pro,
Hannah Walsh,hannah@brightline.co,Brightline,Customer success,+44 20 5550 1234,United Kingdom,Pro,
,chloe@brightline.co,Brightline,Data analyst,+44 20 5550 9876,United Kingdom,Free,Name missing in CRM
Ava Mitchell,ava@brightline.co,Brightline,Marketing manager,+44 20 5550 4567,United Kingdom,Business,
Jordan Reyes,jordan@kestrel.ai,Kestrel,Support specialist,+1 512 555 0166,USA,Pro,
Mateo Alvarez,mateo@alto.es,Alto,Mobile engineer,+34 93 555 0122,Spain,Free,
Tyler Hayes,tyler@kestrel.ai,Kestrel,Sales lead,call me,United States,Pro,Prefers email
Andre Williams,andre@parcel.dev,Parcel,Finance partner,+1 312 555 0188,United States,pro ,
Nathan Cole,nathan@kestrel.ai,Kestrel,Engineering manager,+1 512 555 0144,United States,Business,
Diane Foster,diane@lumen.io,Lumen,Chief operating officer,+1 415 555 0111,United States,Business,Exec sponsor
Hana Sato,hana.sato@kumo,Kumo,Designer,+81 3 5550 1212,Japan,Pro,
Lukas Weber,lukas@feld.de,Feld,Frontend engineer,+49 89 5550 2211,Germany,Free,
Chloe Martin,chloe@maison.fr,Maison,Product manager,+33 1 5550 3344,France,Pro,
Oliver Grant,oliver@harbor.co.uk,Harbor,Head of data,+44 161 555 0100,U.K.,Business,
Leo Park,LEO@NORTHWIND.STUDIO,Northwind Studio,Engineer,+49 30 1234 9999,Germany,Pro,
Isabel Costa,isabel@praia.pt,Praia,Founder,+351 21 555 0123,Portugal,Business,`;
