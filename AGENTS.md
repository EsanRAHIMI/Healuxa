# AGENTS.md — specialist roles and shared conventions

Agent-neutral entry point (Claude Code, Codex, Cursor and others). The binding rules are in
[CLAUDE.md](CLAUDE.md). Claude Code subagent definitions for these roles live in
[`.claude/agents/`](.claude/agents/).

These roles are an organisational structure, not separate repositories or always-on processes. A
coordinating session breaks a request into tasks, hands each to the role that owns the affected paths,
runs independent tasks in parallel, and reviews and merges the result. When two tasks touch the same
paths, they run in sequence on one branch, not in parallel.

| Role (subagent) | Owns | Primary paths |
|---|---|---|
| Architecture (`architecture`) | System architecture, domain boundaries, API and event contracts, cross-service consistency, dependencies | `Healuxa_TechSpec.md`, `Healuxa_DDD_Boundaries.md`, `docs/ARCHITECTURE.md`, `packages/api-contracts`, `packages/event-contracts` |
| Backend (`backend`) | FastAPI services, data models, Alembic migrations, business logic, auth, integrations | `services/*`, `packages/py-common` |
| Web (`web`) | Next.js customer site, doctor and business portals, admin dashboard | `apps/web`, `packages/api-client` |
| Mobile (`mobile`) | Shared Expo / React Native app (iOS + Android), navigation, deep links, native modules, API compatibility | `apps/mobile` |
| AI and care coordination (`ai-care`) | Assistant orchestration, journeys, concierge, referrals | `services/ai-orchestrator`, `services/transformation-engine`, `services/concierge-service` |
| Product and UX (`product-ux`) | Usability, onboarding, accessibility, en/ar/fa and RTL, design system | `packages/design-tokens`, `packages/i18n`, `docs/DESIGN_SYSTEM.md` |
| Security and quality (`security-quality`) | Authorisation, privacy, medical-data protection, review, regression and compatibility testing | cross-cutting; `docs/SECURITY.md` |
| DevOps and release (`devops-release`) | GitHub Actions, cloud dev environment, images, deploy readiness, mobile build and distribution workflows | `.github/workflows`, `scripts/`, `compose.dokploy.yml`, `infrastructure/`, `DEPLOYMENT_HANDOVER.md` |

## Shared conventions

- Branch per task from `origin/main`; PR per complete change; merge only with all CI checks green.
- A change that crosses roles (for example a new endpoint used by mobile) lands as **one** PR that
  updates contract, service, client, gateway allow-list, translations and tests together.
- Contracts first: the OpenAPI / event schema change is part of the same PR and its version is bumped.
- Hand-off between roles is a short note in the PR description: what changed, what was verified
  (commands and results), what was not verified, and what the next role must do.
- Code, docs, commits and PRs are written in English.
- This repository is public: no secrets, personal data, internal hostnames or private business context.
