# Requirements: decision-answer

## Change after build (2026-12-04)

After a judge-style review, the owner raised the shared rule from 40% to 90% agent PRs: the three teams then differ in
direction, not only in size. The start screen, `OPENING_PRESET` and the first preset (`agents-90` in
`ingest/src/scenarios/presets.ts`) use 90%; the 40% presets stay as milder options. Where a criterion below says 40%,
read the current preset. The answer also gives the reviewer change as a percentage of review capacity.

## Introduction

An engineering manager wants an answer, not only charts. The twin now delivers two new computed results: an outlook on the queue, lead time and fix-up work at week 13, and the reviewer count needed to keep the review queue as short as it would be without the change. These are computed only by engine runs in the browser using the existing `runScenario`.

### Glossary

- **Week 13**: the fact week (FACT_WEEK), the last week that `compare` reports on.
- **Outlook**: the baseline and scenario values of REVQ, LEADTM, GHOST at week 13 with their run IDs.
- **Reviewers to hold the queue**: the smallest whole REVIEWERS value (within range, at least 1) that keeps the scenario REVQ at week 13 at or below the baseline REVQ at week 13.
- **Three teams card**: a preloaded repository shown on the start screen with its verdict sentence.
- **Answer panel**: the full-width panel above ws-grid in the Scenario tab showing the queue outlook and staffing answer.

### Constraints

- Simulation contract: the engine owns every number; every displayed number traces to a run ID and variable name.
- Product steering: short plain English in all UI text.
- Tech steering: TypeScript strict, no new dependency.
- Never commit, never touch git, do not edit engine/, ingest/, api/, data/, or docs/.

## Requirements

### Requirement 1: Pure decision functions in `web/src/twin/decision.ts`

**User Story:** As a developer, I need pure functions to compute the outlook and reviewer count so the workspace can show the answer without blocking.

#### 1.1 WHEN outlook is called with twin, model, and agentShare THEN it returns baseline and scenario values of REVQ, LEADTM, GHOST at week 13 with both run IDs
**Acceptance Criterion:** The function uses `runScenario` with overrides `{AGSHR: agentShare}` and returns values at FACT_WEEK for each variable with both run IDs.

#### 1.2 WHEN reviewersToHold is called with twin, model, overrides THEN it finds the smallest REVIEWERS (at least 1, within range) that keeps scenario REVQ ≤ baseline REVQ at week 13
**Acceptance Criterion:** The function uses bisection to find the value and returns `{ needed, current, extra, runId }` or null when no value in range succeeds. `current` is the calibrated REVIEWERS.

#### 1.3 WHEN reviewersToHold finds needed THEN needed holds the queue and needed-1 does not (when needed > 1)
**Acceptance Criterion:** A fast-check property test verifies this for at least 100 generated cases.

#### 1.4 WHEN outlook is called twice with the same controls THEN it returns the same runs
**Acceptance Criterion:** A fast-check property test verifies determinism for at least 100 generated cases.

#### 1.5 WHEN outlook is called with the baseline agent share and no other override THEN needed ≤ current
**Acceptance Criterion:** A fast-check property test verifies this for at least 100 generated cases.

### Requirement 2: Three teams section on StartScreen

**User Story:** As Priya, I want to see what happens to three different teams under the same AI rule before picking one, so I understand that outcomes differ by team history.

#### 2.1 WHEN StartScreen renders with repos THEN ThreeTeams is placed directly under Hero and above RepoEntry
**Acceptance Criterion:** A jsdom test verifies the DOM order.

#### 2.2 WHEN ThreeTeams renders THEN it shows heading "Same rule, three teams" and lead "Let AI agents write 40% of pull requests. Change nothing else. After 13 weeks the model says:"
**Acceptance Criterion:** A jsdom test verifies the text content.

#### 2.3 WHEN ThreeTeams renders THEN each preloaded repo gets one card with repo name, verdict sentence, three rows of baseline→scenario with units, run id, and footer "A comparison inside a model fitted to each team's history, not a forecast."
**Acceptance Criterion:** A jsdom test verifies the structure for each repo.

#### 2.4 WHEN verdict is computed THEN the sentence is chosen by rule: REVQ up 5%+ → "The review queue grows."; GHOST up 50%+ AND at least 5 PRs → "Reviews keep up, but fix-up work piles up."; REVQ down 5%+ → "Reviewers get ahead."; otherwise → "Little changes."
**Acceptance Criterion:** A jsdom test verifies the rule is applied correctly with synthetic data.

#### 2.5 WHEN repos is empty THEN ThreeTeams is not shown
**Acceptance Criterion:** A jsdom test verifies this.

#### 2.6 WHEN judge mode renders StartScreen THEN ThreeTeams does not break the layout and is inert
**Acceptance Criterion:** A jsdom test verifies the section renders without breaking judge mode.

### Requirement 3: Answer panel in workspace

**User Story:** As Priya, I want to see the queue outlook and staffing answer right above the editor so I get the answer before I look at charts.

#### 3.1 WHEN Answer panel renders with no overrides THEN it shows "Change a lever to get an answer."
**Acceptance Criterion:** A jsdom test verifies the text when overrides are empty.

#### 3.2 WHEN Answer panel renders with overrides THEN it shows the queue outlook headline and staffing answer
**Acceptance Criterion:** A jsdom test verifies the structure and text with synthetic runs.

#### 3.3 WHEN extra > 0 THEN it shows "To keep the review queue as short as it would be without this change, you need about {extra} more reviewers ({needed} instead of {current})."
**Acceptance Criterion:** A jsdom test verifies this case.

#### 3.4 WHEN extra ≤ 0 and REVQ is not above baseline THEN it shows "No extra reviewers needed: the review queue is no longer than it would be without this change."
**Acceptance Criterion:** A jsdom test verifies this case.

#### 3.5 WHEN reviewersToHold returns null THEN it shows "No reviewer count in range keeps the queue down."
**Acceptance Criterion:** A jsdom test verifies this case.

#### 3.6 WHEN user has overridden REVIEWERS THEN needed is computed on the other overrides
**Acceptance Criterion:** A jsdom test verifies that REVIEWERS is excluded from the overrides passed to reviewersToHold.

#### 3.7 WHEN Answer panel renders THEN it includes note text "Reviewers are counted as people who authored merged PRs, so read this as a ratio." with the run id
**Acceptance Criterion:** A jsdom test verifies the note is present.

#### 3.8 WHEN overrides change THEN the computation is memoised and does not block typing
**Acceptance Criterion:** The component uses the deferred overrides from TwinWorkspace props.

### Requirement 4: Responsive design and accessibility

**User Story:** As a user on mobile or with assistive technology, I want the new sections to work at 375px width and meet accessibility standards.

#### 4.1 WHEN viewport is 375px wide THEN no horizontal scroll appears
**Acceptance Criterion:** Manual test or automated viewport test confirms no overflow.

#### 4.2 WHEN new sections render THEN headings have proper semantic levels and contrast is at least 4.5:1
**Acceptance Criterion:** A jsdom test or manual check verifies heading levels and CSS variables ensure contrast.

### Requirement 5: Existing tests stay green

**User Story:** As a developer, I need to know the new feature does not break existing functionality.

#### 5.1 WHEN npm run verify runs THEN all existing tests pass
**Acceptance Criterion:** No test that passed before this feature fails after.

#### 5.2 WHEN npm run build runs THEN the build succeeds
**Acceptance Criterion:** The build completes without error.

## Acceptance

- All requirements met with passing acceptance criteria.
- `npm run verify` and `npm run build` both succeed.
- No new dependency added.
- Code style matches existing patterns, CSS uses variables from tokens.css.
- New CSS in `web/src/styles/decision.css` imported in styles.css.
