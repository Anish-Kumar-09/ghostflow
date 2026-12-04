# Design Document: decision-answer

## Overview

This feature adds two computed decision outputs to the twin:
1. **Outlook**: baseline and scenario values of REVQ, LEADTM, GHOST at week 13
2. **Reviewers to hold the queue**: the minimum reviewer count to keep scenario REVQ ≤ baseline REVQ

These are displayed in two new UI surfaces:
- **ThreeTeams** component on StartScreen showing 40% agent share verdict for each preloaded repo
- **Answer** component in TwinWorkspace showing the queue outlook and staffing recommendation

## Architecture

### Module Structure

```
web/src/
  twin/
    decision.ts              # Pure decision functions (new)
    decision.test.ts         # Unit and property tests (new)
  start/
    ThreeTeams.tsx           # Three teams section (new)
    ThreeTeams.test.tsx      # Component tests (new)
  workspace/
    Answer.tsx               # Answer panel (new)
    Answer.test.tsx          # Component tests (new)
  styles/
    decision.css             # Styles for new components (new)
```

### Data Flow

```
TwinWorkspace
  └─ deferredOverrides (from useDeferredValue)
      └─ Answer component
          └─ calls decision.outlook() and decision.reviewersToHold()
              └─ calls runScenario() multiple times (bisection)
                  └─ returns computed results
```

## Component Design

### decision.ts (Pure Functions)

#### `outlook(twin, model, agentShare)`

Returns baseline and scenario values at week 13 for REVQ, LEADTM, GHOST.

```typescript
interface OutlookResult {
  readonly runIds: { readonly baseline: string; readonly scenario: string };
  readonly values: {
    readonly REVQ: { readonly baseline: number; readonly scenario: number };
    readonly LEADTM: { readonly baseline: number; readonly scenario: number };
    readonly GHOST: { readonly baseline: number; readonly scenario: number };
  };
}
```

**Algorithm:**
1. Call `runScenario(twin, model, { AGSHR: agentShare })`
2. Read each variable at FACT_WEEK from both runs using `readAt()`
3. Return structured result

#### `reviewersToHold(twin, model, overrides)`

Finds the smallest REVIEWERS value that keeps scenario REVQ ≤ baseline REVQ.

```typescript
interface ReviewersResult {
  readonly needed: number;
  readonly current: number;
  readonly extra: number;
  readonly runId: string;
}
```

**Algorithm (Bisection):**
1. Get calibrated REVIEWERS as `current`
2. Get REVIEWERS range from PARAMETERS
3. Run baseline (no REVIEWERS override)
4. Binary search over [min, max]:
   - Run scenario with REVIEWERS = mid
   - Check if scenario REVQ ≤ baseline REVQ (tolerance 1e-9)
   - Adjust range based on result
5. Find smallest value that satisfies constraint
6. Return null if no value in range works
7. Otherwise return `{ needed, current, extra: needed - current, runId }`

**Note:** When user has overridden REVIEWERS, exclude it from the overrides passed to this function.

### ThreeTeams.tsx

Placed between Hero and RepoEntry in StartScreen.

**Structure:**
```tsx
<section className="three-teams">
  <h2>Same rule, three teams</h2>
  <p className="lead">Let AI agents write 40% of pull requests...</p>
  <div className="three-teams-grid">
    {repos.map(repo => (
      <a href={...} className="team-card">
        <h3>{repo.repo}</h3>
        <p className="verdict">{verdictSentence(repo)}</p>
        <dl className="metrics">
          <dt>Review queue</dt>
          <dd>{baseline} → {scenario} PRs</dd>
          {/* ... similar for Lead time, Fix-up work */}
        </dl>
        <RunId runId={...} />
      </a>
    ))}
  </div>
  <p className="footer">A comparison inside a model...</p>
</section>
```

**Verdict Logic:**
```typescript
function verdictSentence(repo: TwinRepo): string {
  const { baseline, scenario } = outlook(twin, model, 0.4);
  const revqChange = (scenario.REVQ - baseline.REVQ) / baseline.REVQ;
  const ghostChange = (scenario.GHOST - baseline.GHOST) / baseline.GHOST;
  
  if (revqChange >= 0.05) return "The review queue grows.";
  if (ghostChange >= 0.5 && scenario.GHOST - baseline.GHOST >= 5) {
    return "Reviews keep up, but fix-up work piles up.";
  }
  if (revqChange <= -0.05) return "Reviewers get ahead.";
  return "Little changes.";
}
```

**Not shown when:** `repos.length === 0`

**Judge mode:** Wrapped in `<div inert>` when `entryInert` prop is true.

### Answer.tsx

Full-width panel above ws-grid in the Scenario panel.

**Structure:**
```tsx
<section className="answer-panel">
  {overrides empty ? (
    <p>Change a lever to get an answer.</p>
  ) : (
    <>
      <p className="headline">
        Review queue: {baseline REVQ} to {scenario REVQ} PRs by week 13.
      </p>
      <p className="staffing">
        {extra > 0 ? (
          `To keep the review queue as short as it would be without this change, you need about ${extra} more reviewers...`
        ) : extra <= 0 && scenario REVQ <= baseline REVQ ? (
          "No extra reviewers needed: the review queue is no longer than it would be without this change."
        ) : (
          "No reviewer count in range keeps the queue down."
        )}
      </p>
      <p className="note muted small">
        Reviewers are counted as people who authored merged PRs...
        <RunId runId={...} />
      </p>
    </>
  )}
</section>
```

**Memoization:**
- Uses `deferredOverrides` from TwinWorkspace (already deferred)
- Wraps computation in `useMemo` with deps `[twin, model, deferredOverrides]`
- When REVIEWERS is in overrides, exclude it when calling `reviewersToHold`

## Styling (decision.css)

### ThreeTeams
- `.three-teams`: section wrapper
- `.three-teams-grid`: responsive grid (3 cols desktop, 1 col mobile)
- `.team-card`: card with border, hover effect
- `.verdict`: larger font, prominent
- `.metrics`: definition list, two columns per metric

### Answer
- `.answer-panel`: full-width, padding, border-radius
- `.headline`: larger font, margin-bottom
- `.staffing`: medium font
- `.note`: small muted text

### Responsive
- 375px: single column, no overflow
- Use existing CSS variables from tokens.css

## Testing Strategy

### Unit Tests (decision.test.ts)
- `outlook` returns correct values at week 13
- `reviewersToHold` finds correct minimum
- Edge cases: empty overrides, out of range, no solution

### Property Tests (decision.property.test.ts)
- Fast-check with 100+ cases:
  - `needed` holds queue, `needed - 1` does not
  - Determinism: same inputs → same outputs
  - Baseline case: no extra overrides → `needed ≤ current`

### Component Tests (ThreeTeams.test.tsx, Answer.test.tsx)
- Render with various states
- Verdict logic with synthetic data
- Empty repos case
- Judge mode inert case
- Override handling in Answer

### Integration
- Existing tests stay green
- StartScreen.test.tsx updated if needed to account for new section
- TwinWorkspace.test.tsx unchanged (Answer is a child)

## Performance Considerations

- `reviewersToHold` runs O(log n) scenarios via bisection where n = range size
- Typical range: ~10 values → ~4 runs maximum
- Memoization prevents recomputation on same overrides
- Deferred values prevent blocking during drag

## Accessibility

- Semantic HTML: `<section>`, `<h2>`, `<dl>`, `<dd>`, `<dt>`
- Proper heading hierarchy: ThreeTeams h2, team cards h3
- Link text includes repo name
- RunId component already has visually-hidden full ID
- Color contrast 4.5:1 minimum (using existing CSS variables)

## Error Handling

- `reviewersToHold` returns `null` when no solution exists
- UI shows appropriate message: "No reviewer count in range keeps the queue down."
- Engine errors bubble up through existing error handling in `useScenarioRuns`

## Migration & Rollout

- No breaking changes
- New components opt-in via placement in existing screens
- Existing flows unchanged
- No data migration needed

## Open Questions

None. All design decisions are specified in the brief.

## Appendix: Example Outputs

### outlook() example
```typescript
{
  runIds: {
    baseline: "abc12345-baseline-run-id",
    scenario: "def67890-scenario-run-id"
  },
  values: {
    REVQ: { baseline: 42.5, scenario: 48.3 },
    LEADTM: { baseline: 2.1, scenario: 2.4 },
    GHOST: { baseline: 8.2, scenario: 12.7 }
  }
}
```

### reviewersToHold() example
```typescript
{
  needed: 7,
  current: 5,
  extra: 2,
  runId: "ghi11223-staffing-run-id"
}
```
