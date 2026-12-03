---
name: arc-pro
description: Runs Arc Pro workflows that plan, build, and verify whole interfaces with the Arc UI library, including full-page generation (or just the page plan), brand design-system generation, refactoring existing UI to Arc, and motion, responsive, and accessibility audits with ranked fixes. Use when the user has Arc Pro and asks to plan or build a complete page or app screen, theme Arc for a brand, migrate from shadcn/ui, MUI, Chakra, or custom components, or audit and fix animation, responsiveness, or accessibility on an Arc screen.
---

# Arc Pro workflows

These workflows sit on top of the free Arc skill (`arc`). Its rules still apply: read its SKILL.md first, and finish every workflow with its checklist.md. If the free skill is not installed, load it with `get_skill` over MCP or from `https://uiarc.dev/r/skills/arc/SKILL.md`.

## Pick the workflow

| The user asks to | Workflow |
| --- | --- |
| Build a whole page, screen, or landing page, or plan one first | [full-page-generation.md](full-page-generation.md) (stops after the plan when only a plan is asked for) |
| Theme Arc for a brand, or create a design system on Arc tokens | [design-system-generation.md](design-system-generation.md) |
| Replace custom, shadcn/ui, MUI, or Chakra UI with Arc | [refactor-to-arc.md](refactor-to-arc.md) |
| Add, improve, or review animation | [motion-recommendations.md](motion-recommendations.md) |
| Fix a layout that breaks on phones or tablets | [responsive-optimization.md](responsive-optimization.md) |
| Check or fix accessibility | [accessibility-audit.md](accessibility-audit.md) |

Each workflow has numbered steps, a progress checklist to copy, and a verification loop. Do not skip the plan or the verification.

## Pro access

The Arc MCP server is `https://uiarc.dev/api/mcp`. The first connection asks the user to sign in through their MCP client (a free account is enough); a signed-in account with Arc Pro unlocks Pro content: full source in `get_component`, Pro ids in `get_install_command`, and these skills in `get_skill`. Clients without sign-in, and CI, can send `Authorization: Bearer arc_pro_…` instead.

Installing Pro items with the shadcn CLI always needs a Pro token, whatever the MCP connection. Add this to `components.json` and set `ARC_PRO_TOKEN` in the environment or `.env.local`:

```json
{ "registries": {
  "@uiarc": "https://uiarc.dev/r/{name}.json",
  "@uiarc-pro": { "url": "https://uiarc.dev/r/pro/{name}.json", "headers": { "Authorization": "Bearer ${ARC_PRO_TOKEN}" } }
} }
```

- With Pro access, `get_install_command` returns one command for free and Pro ids together, plus a short form such as `npx shadcn@latest add @uiarc/button @uiarc-pro/dock`.
- Never write the token into a committed file or print it.
- Without Pro access, `get_install_command` skips Pro items. Ask the user to create a token at `https://uiarc.dev/account#pro-access`, or to copy the source from the Manual tab on the item's docs page while signed in. Build against the documented props from `get_component` meanwhile.
- A few Pro blocks ship photos and are not in the registry; with Pro access, `get_component` returns their files to create by hand.
- Never reconstruct or imitate Pro source yourself.

## Shared output rule

Every workflow ends with a short report: what changed (files), which Arc items were used or installed, what is simulated or still needs real data, the checklist result, and anything left for the user.
