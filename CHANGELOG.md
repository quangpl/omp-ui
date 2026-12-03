# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Sidebar: right-click (long-press) a project in **Your projects** and choose **Hide from sidebar** to remove it from the list; a **Hidden projects** row lists hidden ones with an eye button to show them again. Kept per browser; hidden projects stay on the dashboard.
- Voice input: a microphone button on the card composers (new task, inline add, description, answer, feedback, request changes) and the scheduler chat dictates into the field with the browser's speech recognition (Web Speech API); hidden where the browser has none.
- Project header: a **Pull latest changes** button next to the branch menu fast-forwards every project repo's current branch (`POST /boards/:id/git/pull`); it shows how many commits upstream is ahead. Discard all changes stays beside the changes chip.
- Card Ship panel: a **Pull latest changes** button beside **Discard all changes** fast-forwards the project repos (`POST /tasks/:id/git/pull`).
- Create PR/MR saves the opened PR/MR link on the card (`Task.pullRequests`); the Ship panel then shows **Open PR/MR** instead of asking to create it again.
- Activity chat and agent log render images in place when the text links to one (`[shot](…png)`, a bare image URL, or an app file path in backticks) instead of showing only a file chip or path.
- Activity: the **Agent hub** section now shows the roster of omp's Agent Hub (subagents of recent runs with status, model, age, activity, cost/time/requests/tools/tokens, inspector, parent/child tree, activity log) instead of omp usage statistics, which stay on the Stats page (`GET /agent-hub`).
- Card feedback composer (Activity tab and Review chat) accepts attachments like the omp chat input: a paperclip file picker, pasted images/files, and drag & drop. The agent receives them as `@path` mentions, and images also as native image input.

### Changed

- Visualize is now **Activity** (`/activity`; `/visualize` redirects, the Settings → Menu id `visualize` is now `activity` and saved choices carry over). Only the **Agent hub** stays: the factory floor, control room and worksites are gone.
- Agent hub: the final report, error, live output and assignment of an agent render as Markdown with a Rendered / Raw switch, copy and a full-size reader, and the activity log renders responses as Markdown (up to 4000 characters, line breaks kept) instead of one clipped line. The roster is narrower and the inspector wider.
- Code blocks in agent text (agent log, comments, reports, Activity) get syntax colours for common languages and JSON, green/red lines for diffs, a copy button, and collapse past 28 lines.

- Card detail: **Agent log** and **Activity** are merged into one **Activity** tab, a single chronological stream like the OMP CLI (messages, thinking, tool actions, subagents, results) with the composer pinned at the bottom, a **Stop** button, live follow-the-tail scrolling and **Jump to latest**; older runs are collapsed.
- **Restart server** reinstalls the dependencies, rebuilds and restarts the current deployment (background, terminal, pm2 or systemd) instead of pulling or updating omp-ui first; `omp-ui restart` and `omp-ui pm2 restart` take `--install`.
- Stats (quota, balances, usage totals and per-model table) cover only the Main AI provider from Settings → AI Providers; agents, projects and hourly spend are hidden while another provider has usage, as omp cannot split them.

## [0.1.6] - 2026-11-22

### Added

- Stats page: per-model TTFT, tokens/s, cache rate and failures, and a "Usage by project" panel, from `omp stats`.
- Stats icon in the desktop header.

## [0.1.5] - 2026-11-22

## [0.1.4] - 2026-11-22

## [0.1.3] - 2026-11-22

## [0.1.2] - 2026-11-22

## [0.1.1]

### Added

- npm package and `omp-ui` CLI, with pm2 support.
- Onboarding wizard.
- Env vars page.
- Streaming stats.
- Automatic resolution of PR merge conflicts.
- "Advanced" navigation group.
- MIT license.

### Changed

- Renamed the project to OMP-UI.

### Removed

- Memories and SDLC features.

## [0.1.0]

Initial release.
