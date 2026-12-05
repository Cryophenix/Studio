# Claude layer

The rules, agents, skills and hooks every game project shares.

- `rules.md`: the shared rules, pulled into each project CLAUDE.md by an import line.
- `agents/builder.md`: builds one card in a worktree, proves it with before and after sheets, reports in 25 lines.
- `agents/reviewer.md`: read-only check of one change, probes first, at most 12 named views and 5 findings.
- `agents/tripo-operator.md`: makes one asset in Tripo through the user's Chrome; its limits come from the `tripo` key of the project's `studio.config.mjs`.
- `skills/orchestrate/SKILL.md`: runs the cards the user names, one builder each, merges and reports; typed by the user only.
- `skills/concept/SKILL.md`: how concept pictures are made: plan before paint-over, no people, 1 image, at most 3 rounds.
- `skills/lab/SKILL.md`: starts an isolated look lab with `studio lab new`, the brief its one agent gets (alone in its folder, the effects contract, what to hand back), and how its results are taken and ported.
- `hooks/no-comments.mjs`: after each write, tells Claude to remove comments from code files.
- `hooks/studio-read-only.mjs`: blocks writes under a project's `studio/` unless the session runs inside the Studio.
- `hooks/fill-studio.mjs`: at session start, fills an empty `studio/` with `git submodule update --init studio`.
- `settings.example.json`: the `hooks` block of a project's `.claude/settings.json`.
- `fill-studio.mjs` runs from the project's `.claude/hooks/` copy, because in a new worktree `studio/` is still empty when it starts.
- `../tools/claudeSync.mjs`: copies agents, skills and `fill-studio.mjs` into the project's `.claude/`; `--check` exits 1 on drift.
- Hooks run as `node <script>` with no shell, so the same settings work on Windows and WSL.
- No plugin yet: Windows-side Claude has no plugins and cloud sessions skip project plugins.

## Adopting it in a project

1. Add the line `@studio/claude/rules.md` at the top of the project CLAUDE.md, and delete from it every rule this file already holds.
2. Copy the `hooks` block of `settings.example.json` into `.claude/settings.json`.
3. Run `node studio/bin/studio.mjs claude sync` and commit `.claude/agents`, `.claude/skills` and `.claude/hooks/fill-studio.mjs`.
4. Delete the project's old copies of these agents and hooks (`prop-maker`, its own `no-comments.mjs`), and its `cutter` agent: a round of cuts is now one file run by `regions --batch`.
5. Set `tripo: { pbr, maxCredits, floor }` in `studio.config.mjs`, and restart Claude so it loads the agents.
