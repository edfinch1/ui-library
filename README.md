# ui-library (private)

Ed Machin-Finch's licensed copy of **UI Arc Pro** (uiarc.dev): every component, block and screen, plus UI Arc's own build rules ("skills"). Pulled 3 Dec 2026 through UI Arc's MCP server with Ed's Pro licence.

**Private. Never make this repo public, never publish or redistribute the source.** It is licensed to Ed; it is used inside the apps Ed builds (BPG, Greentree, CCS and agency clients). Confirm the licence terms on uiarc.dev cover each new client project.

## What's here
| Path | What |
|---|---|
| `CATALOGUE.md` | All 407 items in one table: category, kind, id, tier, what it is |
| `src/` | The source, laid out exactly where UI Arc's installer puts it (`src/components/arc/<id>/`, shared `src/components/arc/lib/`) |
| `catalogue/components/<id>/`, `catalogue/blocks/<id>/` | Per item: `docs.md` (when to use, when not to, props, keyboard, accessibility), `registry.json` (shadcn registry entry: files, dependencies), `component.json` (full record), `meta.json` |
| `skills/` | UI Arc's rules for building with it. Start with `SKILL.md`, finish with `checklist.md` |

## The screens (full apps, start here)
`metrics-dashboard`, `market-terminal`, `kanban-board`, `project-board`, `gantt-timeline`, `week-calendar`, `month-calendar`, `team-directory`, `inbox-triage`, `support-conversation`, `help-center`, `product-listing`, `product-detail`, `invoice-studio`. Plus `kpi-drilldown`. All in `catalogue/blocks/`.

## Using it in an app
1. Read the item's `docs.md`.
2. Copy its files from `src/` into the app at the same path, plus its `registryDependencies` (other Arc items) and the npm `dependencies` from `registry.json`.
3. Follow `skills/SKILL.md`: semantic tokens only, motion presets from `components/arc/lib/motion-tokens.ts`, light and dark checked, no em dashes.

Alternative: UI Arc's own installer, with the Pro key in the environment (never in a repo): see `catalogue/*/<id>/component.json` field `install`.

## Refreshing
Re-run the pull when UI Arc ships updates; commit as "refresh UI Arc <date>".

## Local changes to UI Arc source
- `env-variables` block: the demo Stripe keys (fake, from UI Arc's sample data) are replaced with `sk_live_demo_placeholder` / `sk_test_demo_placeholder` so GitHub secret scanning accepts the push. Nothing else is modified.
