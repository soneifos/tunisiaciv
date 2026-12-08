Paste this as your first message in Claude Code:

---

Read CLAUDE.md, docs/PLAN.md, docs/CIV_MAPPING.md, config/sources.yaml and config/lenses.yaml.
We're building TunisiaCiv, a Civilization-style map of Tunisia from real public data.

Start with Phase 0 and Phase 1 and work autonomously:
- scaffold the Vite + TypeScript + MapLibre app in web/ (Civ-like parchment style, hex tiles,
  lens switcher, tooltips with Arabic + French names, Sources panel),
- implement the boundary fetch + H3 grid, then each Phase 1 source using /add-source,
- run /qa-layer on every lens before moving on,
- commit after each working step and keep docs/PLAN.md updated.

Never invent data. If a source is blocked or needs an account/key, skip it, note it in
config/sources.yaml with status: blocked and the reason, and continue with the next one.
When Phase 1 is done, give me a short summary and the list of anything you need from me
(API keys, accounts, decisions).
