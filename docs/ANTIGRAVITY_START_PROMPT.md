# Antigravity Start Prompt — AI Context Bridge v0.1

> **Historical reference document:** Preserved from initial M0/M1 onboarding instructions. See `docs/00_OVERVIEW_AND_REGISTERS.md` and `AGENTS.md` for current M1/M2 implemented status and next milestone state.

Read `REQUIREMENTS.md` completely. We are starting implementation now; do not create another lengthy architecture or planning document.

## 1. Inspect first
Inspect the actual workspace/repository: directory tree, README/docs, manifests, package scripts, dependencies, source, tests, build configuration and Git status. Identify the real stack, existing functionality, test/build commands and uncommitted changes. Preserve all user work. Do not assume the repo is empty or matches the proposed stack.

## 2. Report briefly
Give me:
1. Detected stack and architecture.
2. What already works.
3. What is missing for the first milestone.
4. Existing build/test commands and current status.
5. Uncommitted work or risks to preserve.
6. The smallest sensible first implementation task.

Do not stop at a long plan.

## 3. Start building
Begin the first small, meaningful milestone after inspection. Target the working foundation in `REQUIREMENTS.md`:
- If missing, implement project create/view/rename/delete and project brief editing.
- Persist data locally and verify it survives reload/restart.
- Add validation, empty/error states and relevant tests.
- If some functionality already exists, do not duplicate it; implement the next missing foundation behavior.

Do not start browser capture, cross-platform insertion, MCP or later milestones until the foundation works and is tested.

## 4. Non-negotiable constraints
- Preserve existing code, files and uncommitted changes.
- Do not replace the existing stack without a concrete blocker and my approval.
- Follow `REQUIREMENTS.md`.
- No daemon, SQLite backend, MCP, remote APIs, cloud, telemetry, embeddings, auto-capture, network interception or automatic sending in v0.1.
- Never auto-send a context package or auto-approve an AI suggestion.
- Do not add unrelated dependencies/features.
- Ask before changes that materially affect scope, privacy, data safety or user workflow. Use sensible defaults for reversible details.

## 5. Verify and stop at the first milestone
Run relevant existing tests, type checks, lint and build commands. Do not claim commands passed unless you ran them. Report:
- Files created/modified.
- Working behavior implemented.
- Commands run and exact results.
- Known limitations.
- Next concrete milestone.

I want working code in this repository, not another plan. Work incrementally and stop after the first milestone is implemented and verified so I can review it.
