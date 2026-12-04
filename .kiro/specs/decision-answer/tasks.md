# Tasks: decision-answer

## Task 1: Create decision.ts with outlook and reviewersToHold
- [x] Create `web/src/twin/decision.ts` with `outlook()` and `reviewersToHold()` functions
- [x] Add `web/src/twin/decision.test.ts` with unit tests and fast-check property tests
- [x] Run `npm run verify` from web workspace

## Task 2: Create styles/decision.css
- [x] Create `web/src/styles/decision.css` with styles for ThreeTeams and Answer components
- [x] Add `@import './styles/decision.css'` to `web/src/styles.css`

## Task 3: Create ThreeTeams.tsx component
- [x] Create `web/src/start/ThreeTeams.tsx`
- [x] Create `web/src/start/ThreeTeams.test.tsx` with jsdom component tests
- [x] Update `web/src/start/StartScreen.tsx` to place ThreeTeams between Hero and RepoEntry
- [x] Update `web/src/start/StartScreen.test.tsx` and `web/src/App.test.tsx` (new section legitimately changes what they count)

## Task 4: Create Answer.tsx component
- [x] Create `web/src/workspace/Answer.tsx`
- [x] Create `web/src/workspace/Answer.test.tsx` with jsdom component tests
- [x] Update `web/src/workspace/TwinWorkspace.tsx` to place Answer above ws-grid in the scenario panel

## Task 5: Verify and build
- [x] Run `npm run verify` — 1,423 tests pass, typecheck clean
- [x] Run `npm run build` — build succeeds
