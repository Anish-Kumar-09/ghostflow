# Requirements Document


## Change after build (2026-12-05)

The paste-a-repo lookup no longer refuses repositories over the PR cap with `too-busy`. After a judge-style review, a busy
repository is read as a fair sample: 15 PRs from every week through GitHub search, each standing for the others of its
week, capped at 12,000 PRs (`ingest/src/github/fetch-sampled.ts`). Where a criterion below names the cap or `too-busy`,
read this instead.
## Introduction

`resurrection-ui` redesigns the Reality Twin app as two screens in which the 1959 DYNAMO program is the working interface, and lets a manager twin any public GitHub repository.

A blind judge review on 2026-11-28 scored Design 6, Impact 5 and Presentation 3. It found that the twin page is a long wall that opens on "no change", that every repo card leads with "did not beat a naive forecast", that the explanation is hard to read because source chips sit inside its sentences, and that the app works on three repositories only. The owner approved a design on 2026-11-29 (`docs/design/start-screen.png`, `docs/design/twin-workspace.png`).

- **Start screen.** A hero in which 1959 punch cards and a line-printer sheet hand their equation tokens to a live stock-and-flow diagram, an era slider from 1959 to 2026, the three preloaded repositories, and a box that takes `org/repo`.
- **Twin workspace.** The program `delivery.dyn` as an editor whose lever constants are scrubbable chips, the what-if box above it, and the stock-and-flow diagram, chart, result tiles, live probes and explanation beside it. A second tab, Trust, holds the calibration and the backtest.
- **Any public repository.** One new server function that fetches pull requests with the existing `ingest` code, calibrates with the existing `calibrate`, and returns the same summary the preloaded repositories have.

The engine, the model `engine/models/delivery.dyn`, the calibration and the two LLM functions are used as they are. This spec changes the UI, adds one function and the wiring, and makes two additive changes to `ingest` (a shared summary function and a page-size option, see design).

### Glossary

- **Preloaded_Repo**: a repository with a Snapshot and a Calibration_File in `data/repos/` (twentyhq/twenty, supabase/supabase, grafana/grafana). Its Twin_Summary is built at build time.
- **Twin_Summary**: what the browser holds about one repository: counts, the Calibration_File and the resolved presets, with no PR record (`TwinRepo` today). The new function returns the same shape.
- **Card**: one equation line of `delivery.dyn`, with its type letter `L`, `R`, `A`, `C`, `N` or `T`. **Deck**: the cards the editor shows.
- **Lever**: a constant a scenario may override: `AGSHR`, `REVIEWERS`, `TESTGATE`, `PRCAP` (the Parameter_List). Every other constant is fixed.
- **Scrub_Chip**: the inline control that stands for a Lever's value inside its card.
- **Baseline** and **Scenario**: the two engine runs of one scenario over 13 weeks, as today.
- **Hero**: the top band of the start screen. **Era_Slider**: its slider from 1959 to 2026. **Printout**: the engine's line-printer plot of a baseline run.
- **Element**: a named part of the diagram (stock, flow valve or the ghost loop) that corresponds to one or more Cards.
- **Lookup**: one request to the new function for a repository that is not preloaded. **Lookup_Error**: one of the coded failures of a Lookup.
- **AI_Available**, **Fact**, **Marker**, **Template_Explanation**, **Source_Tag**, **Judge_Mode**: as in the `twin-app` spec.

### Repository constraints these requirements respect

- Simulation contract: the engine owns every number; a run is fixed by model hash, parameters, overrides, time settings, seed and engine version; the holdout error always sits next to a forecast; the LLM may output only validated scenario edits and prose that cites run data. No engine change is made here, so the engine semantics version stays as it is.
- Product steering: "the twin suggests / compared with the baseline", never "will happen"; the twin is a policy lab and not a forecaster; no accounts, no private repositories, no storage of user data; the twin models the pipeline and never people; the browser never receives per-PR records.
- Tech steering: TypeScript strict, plain SVG charts, no UI kit, Vercel-style functions, GitHub only from the server with `GITHUB_TOKEN`, every AI feature has a no-AI fallback, no secrets in the repository, `\n` line endings.
- Structure steering: `engine/` imports nothing; files of about 300 lines at most; generated data stays in `data/`; fixtures in `engine/fixtures/` are never edited by an agent.
- The browser makes no request except to files of its own origin, `/api/interpret`, `/api/explain` and `/api/twin`. Fonts are bundled or are system fonts.

### Correctness properties

Each property is a fast-check test with at least 100 generated cases, tagged `// Feature: resurrection-ui, Property N: <title>`.

| Property | Criterion |
|---|---|
| A scrubbed or typed value always lies inside its Lever's range | 4.4 |
| Every Lever at its calibrated value gives the Baseline run and no changed card | 4.7 |
| Citation numbers are consecutive from 1 in order of first use, one footnote per Fact | 6.5 |
| The row wording agrees with the two errors it describes | 7.4 |
| `parseRepoInput` accepts exactly the valid spellings and normalises them | 2.3 |
| A Lookup reply holds no field of a PR record | 3.9 |
| The same records on the same day give the same reply bytes | 3.8 |

## Requirements

### Requirement 1: A start screen where the 1959 program feeds the live twin

**User Story:** As a judge or a manager opening the app, I want to see in the first screen that the old program and the live diagram are the same model, so that I understand why a 1959 language drives a 2026 tool.

#### Acceptance Criteria

1. WHEN the app opens at `/`, THE Start_Screen SHALL show the Hero first and, directly under it with no other section between, the repository entry of requirement 2.
2. THE Hero SHALL show a stack of punch cards at the left whose printed lines are lines of `engine/models/delivery.dyn` as written (type letter and equation), read at build time, and SHALL show no line that the file does not hold.
3. THE Hero SHALL show at the right a live stock-and-flow diagram of the Delivery_Model with the stocks `BACKLOG`, `REVIEW` and `MERGED`, the flows `START` and `MERGE`, and the ghost loop through `REWK`, each labelled with its DYNAMO name, and SHALL show for each stock the baseline value at week 0 and at week 13 of one Preloaded_Repo, with that run's Run_ID in its tooltip and its text for a screen reader. No number in the Hero SHALL be typed into a component.
4. FOR each name in a shown card that is also an Element of the diagram, THE Hero SHALL draw a line from that token to the Element, so that the equation tokens appear to lift off the cards into the diagram.
5. THE Era_Slider SHALL run over the whole years 1959 to 2026, be operable by the arrow keys, and carry an `aria-valuetext` naming the year and what it shows; AT 1959 THE Hero SHALL show the Printout of the same baseline in place of the diagram, AT 2026 it SHALL show the diagram only, and between them it SHALL show both with the weight shifting.
6. WHEN the page opens, THE Hero SHALL move the Era_Slider once from 1959 to 2026 and rest there, and WHILE the user prefers reduced motion THE Hero SHALL open at 2026 with no movement, the ghosts on the loop SHALL not move, and the token lines SHALL be still.
7. THE ghosts on the loop SHALL be as many as the engine's `REWK` rate of the shown baseline gives, by the `ghostPlan` rule that the twin view already uses.

### Requirement 2: Entering a repository

**User Story:** As Priya, I want to pick a team or paste mine in one step, so that I reach a twin without reading anything first.

#### Acceptance Criteria

1. THE repository entry SHALL show one card for each Preloaded_Repo with its name, the number of PRs analysed and the agent share labelled as a lower bound, SHALL show the input "Paste any public repo (org/repo)" beside or under them, and SHALL state that nothing is stored beyond a one-day cache.
2. A repository card SHALL NOT show the backtest verdict, and clicking it SHALL open that repository's twin at `/twin/<owner>/<name>` in one step.
3. THE input SHALL accept `org/repo` and a GitHub address of the form `https://github.com/org/repo` with an optional trailing path, query or `.git`, trim blanks, and SHALL refuse anything else with a message next to the input and no request.
4. WHEN the input names a Preloaded_Repo (whatever the letter case), THE app SHALL open it with no request to `/api/twin`.
5. WHEN the input names any other valid repository, THE app SHALL open `/twin/<owner>/<name>` and show a wait state with the time elapsed and a Cancel button, SHALL show no percentage or step count that it does not know, and SHALL open the twin when the Lookup succeeds.
6. WHEN a Lookup fails, THE app SHALL show the Lookup_Error's message in words and SHALL offer the three Preloaded_Repos as links, for every code of criterion 3.6.

### Requirement 3: Twin any public repository

**User Story:** As Priya, I want to paste my team's repository and get a calibrated twin, so that the answer is about my pipeline and not about a demo.

#### Acceptance Criteria

1. `GET /api/twin?repo=<owner>/<name>` SHALL fetch the pull requests of the repository with the existing `ingest` GitHub code and the server's `GITHUB_TOKEN`, build a Snapshot with the existing `buildSnapshot`, calibrate it with the existing `calibrate`, and answer with a Twin_Summary; the browser SHALL never call GitHub.
2. THE function SHALL check the repository name against the same pattern as `repoFileStem` before any GitHub call, and a name that fails SHALL get `bad-name` with status 400.
3. BEFORE it fetches pages, THE function SHALL ask GitHub (REST) whether the repository exists and is public, and how many PRs were created in the window, in two requests; it SHALL refuse a repository that GitHub reports as private and one that GitHub does not return.
4. THE Limits SHALL be: a window of 39 weeks ending today (UTC), the window of every preloaded twin, with 26 weeks to train and 13 to hold out; at most 600 PRs (first 3,000; lowered after the task 10 measurement) created in the window and the 30 days before it; a deadline of 50 seconds for the whole Lookup inside a function configured for 60 seconds; and one repository per request. A repository over the PR cap SHALL get `too-busy` with the count GitHub reported, before any page is fetched.
5. A repository with fewer than 100 PRs created in the window, or fewer than 20 merged in the 26 training weeks, SHALL get `too-few`.
6. EVERY failure SHALL be a Lookup_Error with a code, an HTTP status, a message in words and no stack: `bad-name` (400), `not-found` (404, "not found, or private; the twin reads public repositories only"), `private` (404, when GitHub reports the repository as private to the token), `too-few` (422), `too-busy` (422), `rate-limited` (429, with `retryAfterSeconds` when GitHub gave one), `slow-down` (429, the per-client limit of criterion 3.10), `timeout` (504), `unavailable` (503, when no `GITHUB_TOKEN` is set), and `failed` (502, any other GitHub failure).
7. WHEN GitHub answers 403 or 429, THE function SHALL wait only if the wait fits in the time left of the deadline, and otherwise SHALL answer `rate-limited` at once, so that no Lookup sleeps past its budget.
8. THE function SHALL keep a successful reply in memory by repository and UTC day, SHALL send `Cache-Control: public, s-maxage=86400` with it so that the edge keeps it too, and SHALL give the same bytes for the same records on the same day; page responses SHALL be cached on disk under the function's temporary folder by day, so that a retry after a `timeout` resumes.
9. THE reply SHALL hold only counts, the Calibration_File, the resolved presets and a notice (window and PR count), and the header `x-twin-cache: hit` or `miss` SHALL say whether it came from the cache; it SHALL hold no field of a PR record, no login, no title hash, no label and no token, and the function SHALL store nothing but the cache of criterion 3.8.
10. THE function SHALL allow at most 6 uncached Lookups for one client address in 10 minutes in one instance, and SHALL answer `slow-down` for the next, so that a stranger cannot spend the token's quota.
11. THE calibration of a pasted repository SHALL use the preloaded Snapshots as its pool for the agent multipliers, as `calibrateRepo` does, and the Calibration_File SHALL list those multipliers as pooled when it did so.

### Requirement 4: The program as an editor with scrubbable levers

**User Story:** As Priya, I want to change the model by changing its cards, so that I see which equations a decision touches.

#### Acceptance Criteria

1. THE editor SHALL show the cards of the Deck of `delivery.dyn` in file order, each with a badge in the gutter holding its type letter (L amber, R cyan, A violet, C green, N grey) so that the letter, and not the colour alone, tells the type, SHALL show a column ruler of 1 to 72 above the cards, and SHALL put the equation of a card from column 7 as the file does.
2. A card whose equation runs past column 72 SHALL show the rest on a continuation line and SHALL never cut text; the description and units that follow an equation SHALL show as a margin note.
3. IN a card of a Lever, THE value SHALL be a Scrub_Chip; the cards of every other constant SHALL show their value as plain text, and the editor SHALL accept no other text input.
4. A Scrub_Chip SHALL change by horizontal pointer drag in whole steps of the Lever's `step` from the Parameter_List, SHALL clamp to its range and round to a whole number when the Lever is whole, and SHALL accept a typed value with Enter or double click to open it, Enter to commit and Escape to cancel; a typed value outside the range or not a number SHALL show a message and leave the card as it was.
5. A Scrub_Chip SHALL be reachable by Tab, have the role `spinbutton` with an accessible name that holds the constant's name and meaning, `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and `aria-valuetext`, and SHALL respond to the arrow keys by one step, Page Up and Page Down by ten steps, and Home and End by the range's ends; the `TESTGATE` chip SHALL toggle between 0 and 1 by the same keys and by Space.
6. EVERY change of a Scrub_Chip SHALL run the engine again through `runScenario` with the checked overrides, so that the diagram, chart, tiles, probes and explanation follow it; the model text SHALL not change, so its hash is the same in every run.
7. A card whose Lever differs from its calibrated value SHALL show its baseline card struck through above the new card, and a margin note saying whether the user or the what-if box changed it; WHEN every Lever is at its calibrated value no card SHALL show a diff.
8. THE editor SHALL show the count of cards in the Deck and of constants a user can change, and a control that shows the remaining cards of the file.

### Requirement 5: The diagram, the chart, the tiles and the live probes

**User Story:** As Priya, I want to see the effect of a card where it happens in the pipeline, so that I trust the connection between the equation and the picture.

#### Acceptance Criteria

1. THE workspace SHALL draw the stock-and-flow diagram from the model: every Element SHALL correspond to a variable of the checked `delivery.dyn`, carry its DYNAMO name, and show its baseline and scenario value at week 13 with the Run_IDs of the two runs; a test SHALL fail when a diagram Element names a variable the model does not have.
2. WHEN a card is hovered or focused, THE diagram SHALL highlight the Elements that the card belongs to, and WHEN an Element is hovered or focused, THE editor SHALL highlight its cards; Elements SHALL be reachable by Tab, and a highlight SHALL show as an outline and not by colour alone.
3. THE ghosts on the diagram's `REWK` loop SHALL be as many as the scenario run's `REWK` rate gives and SHALL show the baseline's as a quieter set, so that the ghosts move back upstream more or less than they do today.
4. THE review-queue chart SHALL plot `REVQ` of the Baseline and the Scenario over 13 weeks and SHALL have a control "Modern | 1959 line printer" that switches it to the engine's Printout of the same two runs, unchanged.
5. THE three result tiles SHALL show lead time (`LEADTM`), review queue (`REVQ`) and ghost work (`GHOST`) at week 13 as baseline â†’ scenario with the change, each with its variable and Run_ID; THE ghost-work tile SHALL also show the change of the same scenario with the test gate switched the other way, from a third engine run, labelled with that run.
6. THE live probes SHALL list `REVTIM`, `CAPAC`, `START` and `GHOST` with their card type letter, baseline â†’ scenario at week 13, and a sparkline of both runs over the 13 weeks that has a text alternative holding its first and last values.
7. EVERY number in criteria 5.1 to 5.6 SHALL be a value of an engine run read through `readAt` or `readWeekMean`, formatted by `format.ts`, and lead time SHALL be shown in weeks as the engine computes it.

### Requirement 6: Asking a what-if, the opening scenario and the explanation

**User Story:** As Priya, I want to type what I am thinking, see which cards it rewrote, and read a short account of what changed that I can follow without decoding it.

#### Acceptance Criteria

1. WHEN a twin opens, THE workspace SHALL apply the preset "Agents write 40% of PRs, plus a test gate", so that the tiles show a visible difference from the Baseline and not "no change", and the what-if box SHALL show that sentence.
2. THE what-if box SHALL sit above the editor; WHEN AI_Available, a submitted sentence SHALL go to `/api/interpret`, the validated overrides SHALL set the chips, and the result line SHALL list each rewritten card with its previous value and any rejected change with its reason.
3. WHEN AI is not available, THE what-if bar SHALL show the four preset sentences as buttons and no text box, and pressing one SHALL apply that preset with no request made.
4. THE what-if path SHALL change only the Levers, through the same validation as the chips, and SHALL never put a number on screen that the engine did not compute.
5. THE explanation SHALL show its citations as superscript numbers, numbered from 1 in order of first use with one footnote for each Fact cited, and each footnote SHALL name the card that the Fact's variable is defined on (for example "REVQ card") or "calibration file", and the run and week; focusing a footnote SHALL highlight that card.
6. THE explanation SHALL keep the Marker validator and the Template_Explanation of twin-app, SHALL show which of the two it is, SHALL read in columns no wider than about 70 characters, and SHALL say "the twin suggests" or "compared with the baseline" and never "will happen".

### Requirement 7: Trust, in the right order

**User Story:** As Priya, I want to be told what the twin is for before I am told where it falls short, so that I read the backtest as a limit of a tool I can use.

#### Acceptance Criteria

1. THE workspace SHALL have two tabs, Scenario (the default) and Trust, as the WAI-ARIA tabs pattern describes, with the tab in the address as `?view=trust`.
2. THE Trust tab SHALL begin with what the twin is for ("it compares rollout choices against a calibrated baseline") and then show the calibration card with the backtest, the earlier calibrations and the limits of the data.
3. THE Scenario tab SHALL show a single slim line: "Policy lab, not a forecaster", the backtest verdict in short words, and a link to the Trust tab; no other part of the Scenario tab or of the start screen SHALL state the verdict.
4. THE calibration card SHALL show for each output the twin's holdout error and the naive forecast's error side by side, and a word that agrees with them ("lower", "higher", "equal" or "not measurable"); it SHALL NOT print a phrase such as "better than naive" inside the cell of an error, and WHEN both errors are above 100% it SHALL say that neither describes those weeks.
5. THE fix of criterion 7.4 SHALL be at its cause: the comparison is made in one function of `describe-calibration.ts` and the card prints only what it returns; the 134.1% against 138.4% row of grafana/grafana SHALL read "twin 134.1%, naive 138.4%: lower, but both above 100%".
6. THE overall verdict SHALL stay the one `verdictOf` of `ingest` computes (lower on both outputs), and no UI code SHALL recompute it.

### Requirement 8: Judge mode, motion, accessibility and small screens

**User Story:** As a judge with 60 seconds on any device, I want a guided path through both screens that works with no AI, so that I see the idea from the old program to the ghost work.

#### Acceptance Criteria

1. `/?judge=1` SHALL guide five steps, with `Back`, `Next`, a step indicator and the step in the URL: (1) the Era_Slider at 1959 and the Printout; (2) the slider at 2026 and the live diagram; (3) a twin opened (the first Preloaded_Repo, or `repo=`); (4) the what-if sentence asked, with the cards rewriting and the ghosts moving; (5) the ghost-work tile with and without the test gate; each step with a title and at most two sentences.
2. WHILE no LLM is configured, THE Judge_Mode path SHALL complete making no request except static files, with no request to `/api/interpret`, `/api/explain` or `/api/twin`, and a component test SHALL show the five steps with `fetch` failing.
3. EVERY screen of the app (start, scenario, trust, the Lookup wait state and each Lookup_Error, and each judge step) SHALL have no axe violation of the WCAG 2.1 A and AA rules at 1280 px and at 375 px wide, and its text SHALL have a contrast ratio of at least 4.5 to 1.
4. AT 375 px wide, THE editor and the diagram SHALL stack, the document SHALL not scroll sideways, and an element SHALL not extend past the right edge except a region that scrolls inside its own box.
5. THE app SHALL keep every control reachable and usable by keyboard alone, including the Era_Slider, the Scrub_Chips, the tabs, the chart toggle, the diagram Elements and the footnotes, and SHALL show a visible focus ring on each.
6. THE change SHALL be covered by unit tests of the new logic, updated Playwright specs for both screens, the Lookup flow (with `/api/twin` answered by the test) and the judge path, and `npm run verify` and `npm run e2e` SHALL pass.
