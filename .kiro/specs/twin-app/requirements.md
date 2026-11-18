# Requirements Document

## Introduction

`twin-app` is the web app and the two serverless functions of Reality Twin. Priya, an engineering manager, opens it with no login and no setup, picks one of three preloaded repositories, sees the twin of that team's delivery pipeline with its honest backtest, runs "agents write 40% of our PRs" and its guardrail variants, watches ghost work (rework) move back upstream, and reads a short explanation in which every number is cited to a run.

The app uses `@reality-twin/engine` and the `ingest` workspace as they are. The twin-core spec supplies the Snapshot and Calibration_File of each preloaded repository, the Delivery_Model, the presets and `compare`. There is no account, no saved scenario, no private repository, no paste-your-own-repository box and no editing of `.dyn` models in the browser.

### Glossary

- **Preloaded_Repo**: a repository whose Snapshot (`data/repos/<owner>__<name>.json`) and Calibration_File (`...calibration.json`) twin-core wrote. The app offers these and no others.
- **Twin_Data**: the module that the build produces from the Preloaded_Repos, the text of `engine/models/delivery.dyn`, the parameter list and the presets.
- **Scenario_Constant**: `AGSHR`, `REVIEWERS`, `PRCAP` or `TESTGATE`, the constants a scenario may override (twin-core). The **Parameter_List** is these four with their ranges.
- **Baseline** and **Scenario**: the two engine Run_Results of one scenario run, over 13 weeks.
- **Source_Tag**: the short Run_ID and the variable name shown with a model number, and the week when it applies.
- **Fact**: one engine value (or one Calibration_File error) with an id, its Run_ID, variable, week, value and the exact display text a sentence may show.
- **Marker**: `{F3}`, a reference to a Fact written after a number in an explanation.
- **Template_Explanation**: the explanation the app builds from Facts without an LLM.
- **Ghost work**: rework PRs, as in `.kiro/steering/product.md`. In the animation it is the `REWK` rate of the Delivery_Model.
- **AI_Available**: `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` are all set in the function's environment.
- **Judge_Mode**: the guided path at `/?judge=1`.
- **Verify**: `npm run verify` (typecheck and all tests).

### Repository constraints these requirements respect

- Simulation contract (`.kiro/steering/simulation-contract.md`): the engine owns every number; a run is determined by model hash, parameters, overrides, time settings, seed and engine version; the holdout error always sits next to a forecast; the LLM may output only validated scenario edits and prose that cites run data.
- Product steering: Priya's three questions, the honest backtest, no accounts, no private repositories, no prediction of individual developers, and Halloween touches only where they do work (ghost work, the line printer).
- Tech steering: TypeScript strict, Node 22, Vite + React, plain SVG charts, no UI kit, Vercel-style functions, LLM through `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` with a no-AI fallback for every AI feature, GitHub never called from the browser, no secrets in the repository, `\n` line endings.
- Structure steering: `engine/` imports nothing; files of about 300 lines at most; every task ends with `npm test` and `npm run typecheck` passing.
- Tests use recorded data under `ingest/test-data/` and never read `data/repos/`; only the last task builds against `data/repos/`.

### Correctness properties

Each property is a fast-check test with at least 100 generated cases, tagged `// Feature: twin-app, Property N: <title>`.

| Property | Criterion |
|---|---|
| The template always passes the validator | 5.5 |
| A number that is not a fact is rejected | 5.5 |
| Interpret keeps only valid overrides | 6.4 |
| Ghost count is proportional to the rework flow | 4.5 |
| Same controls, same runs; no overrides is the baseline | 3.3 |

## Requirements

### Requirement 1: Preloaded repositories, landing page and build data

**User Story:** As Priya, I want to see which teams I can try the twin on and how far to trust each one before I click, so that I never wonder whether I can paste my own repository.

#### Acceptance Criteria

1. WHEN the app is built, THE Build SHALL read every Snapshot in `data/repos/` that has a Calibration_File and produce Twin_Data holding, for each repository, the counts of PRs, agent PRs and rework PRs, the Calibration_File and the resolved presets, and SHALL fail with a message that names the file when no repository is found, when a Calibration_File's `engineVersion` differs from the engine's, or when its `snapshotHash` is not the hash of the Snapshot beside it.
2. THE Landing page SHALL show one sentence that tells the story (General Electric's 1950s hiring swings, DYNAMO in 1959, your team today), a "Try the twin" button, and one card for each Preloaded_Repo with its name, the number of PRs analysed, the agent share labelled as a lower bound, and the backtest verdict in words.
3. THE Landing page SHALL state in plain words that this version works only on the preloaded repositories, and THE app SHALL offer no input for another repository.
4. THE browser SHALL contain no token or key and SHALL make no request except to files of the same origin and to `/api/interpret` and `/api/explain`.

### Requirement 2: The twin view and the calibration card

**User Story:** As Priya, I want to see the pipeline as stocks and flows with the calibrated numbers and a plain account of how well the twin did on weeks it had not seen, so that I know how far to trust a forecast.

#### Acceptance Criteria

1. WHEN a Preloaded_Repo is opened, THE Twin_View SHALL draw the pipeline as Backlog, Review and Merged with the flows between them and Ghost work looping from Merged back to Backlog, and SHALL show the Baseline values of the Levels and rates at a week the user selects (0 to 13), read from the Baseline run.
2. THE app SHALL show a Source_Tag with every number that comes from a run, with the full Run_ID available as text, and every number that comes from the Snapshot or the Calibration_File SHALL be labelled with its source and the Snapshot's `asOf` date.
3. THE Calibration card SHALL state in plain words, for merges per week and for open WIP: the training error, the holdout error, the naive-baseline error and the number of weeks scored; it SHALL name any constant that was pooled from other repositories; and it SHALL say "not measurable" when an error is `null`.
4. THE Calibration card SHALL state that the agent count is a lower bound, that rework is a PR that reverts or fixes an earlier merged PR within 30 days, and that `REVIEWERS` is the number of distinct authors of merged PRs, used as a proxy.
5. WHEN a repository's verdict is `does-not`, THE app SHALL show it with the same size and prominence as `beats-baseline`, and SHALL repeat it in the results header of every scenario for that repository.

### Requirement 3: The scenario lab

**User Story:** As Priya, I want presets, sliders and a plain-English box to describe a what-if, so that I can compare "agents write 40%" with its guardrails on my team's twin.

#### Acceptance Criteria

1. THE Scenario lab SHALL provide the four presets of twin-core criterion 5.5 as buttons labelled "Agents write 40% of PRs", "...plus a test gate", "...plus one more reviewer" and "Cap PR size", and WHEN one is chosen THE app SHALL set the controls to its override set and run it.
2. THE Scenario lab SHALL provide a control for each Scenario_Constant with the range, step and integer rule of the Parameter_List, show the calibrated value beside the current one, and provide a reset to the calibrated values.
3. WHEN the controls change, THE app SHALL run the Delivery_Model in the browser with the engine for 13 weeks, as a Baseline and a Scenario, each with its Run_ID; two runs with the same controls SHALL give the same Run_IDs, and a Scenario with no overrides, or with every constant at its calibrated value, SHALL have the Baseline's Run_ID.
4. FOR ALL four presets and for no overrides on the recorded repository, THE browser run SHALL give the same Run_IDs as twin-core's `simulate` and the same delta rows as `compare`.
5. WHEN the user submits text in the "Ask a what-if" box and the function answers `ok`, THE app SHALL set the controls to the validated overrides, run them, and show in words what was understood and which parts were rejected and why.
6. WHILE AI_Available is false or the functions cannot be reached, THE app SHALL replace the "Ask a what-if" box with a notice that says AI is not configured, and the presets, controls and every result SHALL work unchanged.

### Requirement 4: Results, the ghost-work animation and the line printer

**User Story:** As Priya, I want to see lead time, review queue, merges and ghost work for the baseline and the scenario, and to see the ghost work move back upstream, so that I understand why a guardrail helps.

#### Acceptance Criteria

1. THE Results SHALL show four charts, of `LEADTM`, `REVQ`, `MERGWK` and `GHOST` over weeks 0 to 13, each with the Baseline and the Scenario drawn as plain SVG from the values the engine returned at whole weeks.
2. EACH chart SHALL tell its two series apart by line style as well as colour, SHALL carry a title and the two Run_IDs, and SHALL have a table of the plotted values that a screen reader can reach.
3. THE Results SHALL show a table of the deltas at weeks 4, 8 and 13 for the five outputs of the Delivery_Model, taken from `compare`, with both Run_IDs.
4. THE Ghost-work view SHALL draw the loop from Merged back to Backlog and move faint ghosts along it, with a play and pause control and a week selector, and SHALL show in text the week, the `REWK` value and the ghost count, so that the animation adds nothing that the text lacks.
5. THE number of ghosts at a week SHALL equal the `REWK` value at that week multiplied by one ghost per PR/week and rounded to a whole number, at the same scale in every lane, and a view of the Baseline and one or two Scenarios SHALL use one lane for each run.
6. THE Results SHALL offer a toggle that shows the engine's line-printer plot of the run (`linePrint`) unchanged, in monospace green on black, beside the modern chart, and WHILE the screen is 375 px wide THE plot SHALL scroll inside its own box.

### Requirement 5: The explanation and the AI boundary

**User Story:** As Priya, I want a short explanation of what a scenario did, in which every number points to a run, so that I can trust each sentence and check it.

#### Acceptance Criteria

1. THE Explanation panel SHALL show 3 to 5 sentences about the current scenario, with each number followed by its citation, which shows the Run_ID, the variable and the week.
2. THE app SHALL build the Facts for an explanation only from the Baseline and Scenario Run_Results, the `compare` rows and the Calibration_File, and THE explanation SHALL contain no number that is not the display text of a Fact.
3. WHEN AI_Available is false, the function fails or times out, or the reply fails the check of 5.4, THE app SHALL show the Template_Explanation built from the same Facts and SHALL label the text as templated; otherwise it SHALL label the text as written by the model and checked.
4. WHEN `/api/explain` gets a model reply, THE function SHALL accept it only when it has 3 to 5 sentences, every Marker names an existing Fact, every number is directly followed by a Marker of a Fact whose display text equals the number (a number after the word "week" may instead equal a Fact's week or the horizon), and it holds no number word from the deny list; otherwise it SHALL return the Template_Explanation with the failed rule, and THE app SHALL run the same check again before it shows a model text.
5. FOR ALL generated Fact lists, THE Template_Explanation SHALL pass the check of 5.4, and FOR ALL generated Fact lists, a text in which a number is replaced by a number that is not the display text of its cited Fact, or in which a number has no Marker, SHALL fail it.
6. EVERY explanation SHALL end with a sentence that states the repository's verdict and holdout error, whatever the verdict is.

### Requirement 6: Interpreting a what-if

**User Story:** As Priya, I want to type "what if agents write 40% and we add a test gate" and see what the twin understood, so that I can trust that a sentence changed only the levers the twin has.

#### Acceptance Criteria

1. WHEN `/api/interpret` gets a reply from the model, THE function SHALL keep an entry only when its name is in the Parameter_List, its value is a finite number inside the range, and its value is whole where the constant is an integer or 0/1 constant; it SHALL list every other entry as rejected with the reason, and SHALL build the sentence of what was understood from the kept entries and the Parameter_List labels, not from the model's text.
2. WHEN AI_Available is false, a `GET` of `/api/interpret` SHALL answer `{ ai: false }` and a `POST` SHALL answer `unavailable`; WHEN the endpoint fails, times out after 8 seconds or answers with no JSON object, THE function SHALL answer `unavailable` or `unparseable` with a 200 status and no stack trace.
3. THE functions SHALL reject a request body over 4 KB and an `interpret` text over 300 characters, SHALL store nothing, and SHALL log no request text, and no response SHALL contain `LLM_API_KEY`.
4. FOR ALL generated model replies, THE `overrides` of the result SHALL contain only Parameter_List names with valid values, AND the Parameter_List SHALL equal the ranges of twin-core's scenario validation and name only constants that `listGivenConstants` reports for the Delivery_Model.

### Requirement 7: Judge mode

**User Story:** As a judge with 60 seconds, I want a guided path that needs no setup and no AI, so that I see the idea, its honesty and its payoff in four clicks.

#### Acceptance Criteria

1. WHEN `/?judge=1` is opened, THE app SHALL open the first Preloaded_Repo in code-unit order (or the one named by `repo=`) and show step 1 of 4 with `Back` and `Next` controls, a step indicator, and the step number in the URL, and WHEN the user leaves Judge_Mode THE app SHALL return to the normal flow.
2. THE four steps SHALL be: the twin with its baseline numbers; its backtest, with the Calibration card open and the verdict shown whatever it is; the preset "Agents write 40% of PRs" with its results; and the preset "...plus a test gate", which SHALL end on the ghost-work comparison with three lanes (today, 40% agents, 40% agents plus the gate), each step with a title and at most two sentences.
3. WHILE no LLM is configured, THE Judge_Mode path SHALL complete with no request except static files, and a component test SHALL show the four steps with `fetch` failing.

### Requirement 8: Design, accessibility and deployment

**User Story:** As a judge on any device, I want a calm, legible dark app that works down to a phone and deploys to Vercel as it stands, so that nothing about the build or the screen gets in the way of the idea.

#### Acceptance Criteria

1. THE app SHALL be dark, calm and legible, use Halloween touches only for ghost work and the line printer, and WHILE the viewport is 375 px wide THE page SHALL not scroll sideways (a box that scrolls inside itself, such as the line printer, is allowed).
2. THE app's text SHALL have a contrast ratio of at least 4.5 to 1 and its graphics and control borders at least 3 to 1, and an axe-core run with the WCAG 2.1 A and AA rules on the Landing, Twin view, Results and each Judge_Mode step, at 1280 px and at 375 px, SHALL report no serious or critical violation.
3. EVERY control SHALL work with a keyboard alone, show a visible focus, and carry an accessible name; WHILE the user prefers reduced motion, THE ghosts SHALL not move on their own; and the animation SHALL have a pause control.
4. WHEN `npm run build` runs at the repository root, THE Build SHALL produce the static app in `web/dist`, and a Playwright test SHALL open `/?judge=1` on the production build with no LLM variables, pass the four steps, and see the verdict text and three ghost lanes at the end.
5. THE repository SHALL contain a `vercel.json` that runs the root build, serves `web/dist`, rewrites every path that is not under `/api/` to `index.html`, and deploys `api/interpret.ts` and `api/explain.ts` as the only functions, and `.env.example` SHALL list every variable the functions read.
