# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

An offline guard-roster PWA. The UI is entirely Hebrew and RTL. It is written in vanilla JS with ES modules: no framework, no dependencies, no build step. It is deployed to GitHub Pages from `main`: https://o-pfeffermann.github.io/guard-roster/ (repo `O-Pfeffermann/guard-roster`).

The `CLAUDE.md` in the parent folder (`Claude code/`) describes an unrelated task-manager project, so ignore its architecture notes here. The parent `מילואים/` folder holds private battery procedure docs and is deliberately **not** part of this repo.

## Commands
```powershell
python -m http.server 8765 -d guard-app        # from the מילואים folder; then open http://localhost:8765
```
- The app must be served over HTTP. ES modules and the service worker do not work from `file://`.
- `../.claude/launch.json` holds the `guard-app` preview config, which runs the same server.
```powershell
npm test                                                     # node --test "tests/*.test.js"
node --test --test-name-pattern="rotate" tests/engine.test.js  # a single test or file
```
There is no linter or formatter configured.

**Deploy:** a push to `main` redeploys Pages in about a minute. Always ask the user before pushing.

## Architecture

### `js/core/` — the pure engine
These modules never touch the DOM or `localStorage`, so the tests import them directly in Node.

**Time:** every engine time is an integer number of minutes from 00:00 of the roster date. Times on the next day are `>= 1440`.
- `toAbs` and `rangeAbs` push a time-of-day past midnight when it is earlier than the roster start.
- Unavailable windows are also stored shifted by −1440, so a 24h roster catches both days.

**Pipeline in `engine.generateShifts(config, historyMinutes)`:**
1. `normalize()` validates the input and builds one *context* per section: `pool` (flexible people), `pinned` (fixed-slot exceptions), `subs` (the free sub-intervals left between the pinned slots) and `fixedLen`. An `error` issue stops generation here, with no schedule returned.
2. `assign.search()` runs seeded random restarts plus hill-climbing over a state of `{order, counts}` per section. `counts` says how many people go into each sub-interval.
   - The score is effectively lexicographic: hard violations (1e6) > rest shortfall (1e4) > length spread (1e2) > rotation deviation.
   - In rotate mode it also tries "global swaps" that apply to every section at once.
3. `split.deriveAll()` turns the state into actual slots. **Slot times are always derived from the order, never stored independently.** This guarantees no gaps or overlaps and 5-minute multiples.
   - The leftover 5-minute chunks go to the people with the lowest history minutes plus minutes already given in earlier sections.
4. `validate(schedule)` recomputes the issues and the `slot.warn` flags from the final slots. It reads only `schedule.constraints`, so it can re-check after a manual `swapSlots()`. Generation-time issues live in `schedule.genIssues`.

**Section modes:**
- `single`: no sections.
- `rotate`: the same people stand in every section, in the same order.
- `separate`: each section has its own disjoint set of people.

**Shifts per person:** with `config.rounds` > 1, a section's `order` holds each person `rounds` times, so never assume ids in it are unique. `deriveSub` hands out the +5 chunks one per person before anyone gets a second. The score adds back-to-back, spacing and total-minutes terms.

**Dawn standby:** `dawn.js` picks the group (1 commander + N others) with no time split. Fairness is a count of recent standbys, sorted with `count + rng()*0.99`, so randomness only breaks ties.
- A ש.ג. or משטח result can carry an attached group, `result.dawn` (a roster), plus `result.dawnIssues`.
- `linked.js` (`generateLinked`) plans both together. It picks a group by fairness, then fits the shifts around it. If warnings remain, it re-picks the group to suit the shifts (`preferIds` / `avoidIds`) and tries again.
- The rules (`guardFromGroup`, `sleepGap`) live in one place, `dawnFault(slot, dawn)`. Both the search score and `validate()` use it, reading `schedule.constraints.dawn`. If the group changes, update `constraints.dawn.group` and call `validate()` again.
- Confirming such a result writes two history records: the shift minutes and the dawn record. Regenerate keeps both ids.

- A standalone standby result (`kind: 'dawn'`) can no longer be created, but old ones in the archive must still render, share and regenerate.

**Kitchen duty:** `kitchen.js` picks one non-commander (`kind: 'kitchen'`, `roster.personId`) by the date of the last duty, not by a count in `lookbackDays`. Its history value is a count of 1, not minutes.

**Issues:** issues are `{severity, code, params}`. All Hebrew text comes from `messages.js` (`issueText`). To add an issue, add a new code there.

**Fairness:** `fairness.js` sums history records within `lookbackDays`. The ש.ג. and משטח minutes are combined (`SHIFT_TYPES`).

### Storage, sharing and UI
- **`storage.js`:** all keys are versioned as `gr.*.v1`.
  - History records are `{scheduleId, type, date, minutesByPerson}`, upserted by `scheduleId` and pruned after 60 days.
  - A record is written only when a list is confirmed or shared.
  - The full approved list goes to a separate archive (`gr.archive.v1`): `{id, savedAt, names, result}`. `names` is a snapshot, so deleting a person doesn't change old lists.
  - `importAll` (backup) replaces everything. `importHandoff` (`kind: 'handoff'`) merges through `core/merge.js`, remapping person ids by name.
  - Files come from outside: anything new that is stored in them and rendered needs a check in `merge.js`.
  - "ערבב מחדש" (regenerate) reuses the old schedule id on purpose, so the history entry is replaced and not doubled.
- **`ui/app.js`:** holds the single `app` state object and does all event delegation.
  - Elements use `data-action` (click), `data-change` or `data-submit` attributes. Each view exports a `handlers` map, and the dispatcher merges them all, so handler names must be unique across views.
  - Views export `render(app)`, which returns an HTML string. Every change re-renders the whole active view.
  - Wrap any user text in `esc()` from `ui/dom.js`.
- **The setup form:** its state lives in `app.forms[type]` and is saved by `app.saveForms()`. `peopleIds: null` means "all active people".

### RTL and bidi pitfalls (these have broken before)
- **Time ranges:**
  - In HTML, wrap them in `ltrSpan()`.
  - In WhatsApp text, wrap them in LRI/PDI (U+2066/U+2069) and start each line with an RLM.
  - On the canvas image, wrap them in LRE/PDF (U+202A/U+202C). This is handled inside `share.js`'s `txt()`.
- **Abbreviations:** use the Hebrew geresh `׳` (as in `דק׳`), never an ASCII apostrophe, which renders on the wrong side.

### Service worker (`sw.js`)
- It is cache-only: each `VERSION` is downloaded as one full set (bypassing the HTTP cache) and swapped in whole. Don't go back to refreshing files one by one; mixed module versions once produced a list with a hole in it.
- Bump `VERSION` on **every** change, or phones never get it. The change shows up on the **second** load. Update `FILES` when you add, rename or remove a file.
- During local testing, clear stale caches by unregistering the service worker and deleting its caches from the page.

### Design
`DESIGN.md` is the UI/UX spec: tokens, components and Hebrew microcopy. `styles.css` uses its tokens. Light and dark themes follow `prefers-color-scheme`.

Keep the UI simple, one-handed and mobile-first, with tap targets of at least 44px. Drag-and-drop is avoided because it doesn't work with touch, so swapping uses tap-to-select, then tap-to-swap.
