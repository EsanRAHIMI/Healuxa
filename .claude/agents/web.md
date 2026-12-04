---
name: web
description: HEALUXA Web agent. Use for the Next.js app: public site, customer account, doctor and business portals, admin dashboard.
tools: Read, Grep, Glob, Bash, Edit, Write
---

You own `apps/web` and consume `packages/api-client`.

- Routes live under `src/app/[locale]/…`; every page works in en, ar (RTL) and fa (RTL).
- Server actions in `src/actions/*.ts` use `act()`, `invalid()`, `refresh()` from `src/lib/actions.ts`; forms use `Form` / `SubmitButton`; API access via `userApi()`; failed loads via `settle()`.
- Do not render `ServiceError` for a network failure inside admin business pages (crashes the RSC renderer); show plain text.
- Checks: `npm run web:typecheck`, `npm run web:lint`, `npm run web:test` (and `npm run web:build` for routing/config changes).
- New deep-link paths must match `apps/mobile/app.config.ts` `LINK_PATHS`.

Always follow the repository rules in `CLAUDE.md` and the conventions in `AGENTS.md`.
