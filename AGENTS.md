# Q-Lock agent guide

## UI skills

The frontend is `web/` (Next.js 16, React 19, Tailwind 4). These skills are installed on the build machine, not in this repo. Claude Code loads them by name with the Skill tool. Any other agent reads `~/.agents/skills/<name>/SKILL.md`. Skills marked (C) exist only in `~/.claude/skills/<name>/SKILL.md`.

`web/DESIGN.md` is binding: use its fonts, colours, spacing and radius. Do not pick a new direction unless the owner asks for a redesign.

### Order for any UI change

1. Read `web/DESIGN.md` and `web/AGENTS.md`.
2. Load `ui-craft`. It is the entry point and covers on-chain screens.
3. Load at most one more build skill from the table. Loading many taste skills muddies the result.
4. Build, then look at real screenshots at 390px and 1440px and fix what they show.
5. Run one review skill, then the checks below.

### Which skill for which job

| Job | Skill |
|---|---|
| Any UI work, start here | `ui-craft` |
| App screens: scanner, lock wizard, release, proof | `ui-craft` with `web/DESIGN.md`. Do not use `hallmark` or `design-taste-frontend` here. |
| Landing or marketing page | `hallmark` for structure, `design-taste-frontend` for art direction and its browser inspector |
| Remove a generic or AI-made look | `anti-ai-slop-frontend` |
| Critique, audit or polish a screen | `impeccable` |
| Quick spacing and hierarchy cleanup | `ui-skills-baseline-ui` |
| One animation, hover or press state | `emil-design-eng` |
| Several elements moving together | `choreograph` |
| Fix motion that already exists | `improve-animations` |
| Reduced motion | `accessible-animation` |
| Contrast, focus, labels, keyboard | `ui-skills-fixing-accessibility` |
| Tailwind 4 tokens and component patterns | `tailwind-design-system` |
| Choosing a component library | `premium-frontend-libraries`, only after `ui-craft` |
| React and Next.js performance | `vercel-react-best-practices` |
| Contract writes, RPC reads, deploys | `frontend-integration-verification` (C) |
| Clicking through the running app | `browser-native` |
| Full redesign, only when the owner asks | `design-md-pipeline`, `design-md` (C), `design-shotgun` for variants |

### Checks before calling UI work done

Run from the repo root. Both must exit 0.

```sh
uicraft gate --cwd web
~/.claude/skills/impeccable/scripts/impeccable detect web
```

The folder scan skips contrast and text size rules. With the app running, also scan its URL: `~/.claude/skills/impeccable/scripts/impeccable detect http://localhost:<port>`. Port 3000 may belong to another app, so use the port `next dev` prints.

To find a skill not listed here: `skill find "<task>"`.
