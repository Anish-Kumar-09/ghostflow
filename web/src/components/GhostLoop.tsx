import { useId, useState, type CSSProperties } from 'react';
import { fixed1 } from '../format.ts';
import type { GhostLane } from '../twin/ghost-lanes.ts';
import { GHOST_LOOP_SECONDS, LOOP, ghostPlan, type PlannedGhost } from '../twin/ghosts.ts';
import { readWeekMean } from '../twin/read-run.ts';
import { PIPELINE_LAST_WEEK } from '../twin/run-scenario.ts';
import { usePrefersReducedMotion } from '../twin/use-reduced-motion.ts';
import { SourceTag } from './SourceTag.tsx';

export interface GhostLoopProps {
  /** One lane for each run, one to three, drawn at one scale. */
  readonly lanes: readonly GhostLane[];
}

const ARC = `M${LOOP.startX} ${LOOP.baseY} Q${(LOOP.startX + LOOP.endX) / 2} ${LOOP.baseY - 2 * LOOP.rise} ${LOOP.endX} ${LOOP.baseY}`;
/** The loop arrives at the Backlog going down and to the left; the arrowhead points that way. */
const ARRIVAL_DEGREES = (Math.atan2(4 * LOOP.rise, LOOP.endX - LOOP.startX) * 180) / Math.PI;

/** A ghost, centred on its own origin: a round head, a wavy hem and two eyes. */
function Ghost({ ghost, moving }: { readonly ghost: PlannedGhost; readonly moving: boolean }) {
  const style = {
    '--lift': `${ghost.lift}px`,
    ...(moving ? { animationDuration: `${GHOST_LOOP_SECONDS}s`, animationDelay: `${-ghost.phase * GHOST_LOOP_SECONDS}s` } : {}),
  } as CSSProperties;
  return (
    <g className="ghost" transform={`translate(${ghost.x} ${ghost.y})`} style={style} data-phase={ghost.phase}>
      <g className="ghost-glyph">
        <path className="ghost-body" d="M-8 9V-1a8 8 0 0 1 16 0V9l-2.67-3-2.66 3-2.67-3-2.67 3-2.66-3z" />
        <circle className="ghost-eye" cx="-3" cy="-1.5" r="1.6" />
        <circle className="ghost-eye" cx="3" cy="-1.5" r="1.6" />
      </g>
    </g>
  );
}

function plural(count: number): string {
  return count === 1 ? '1 ghost' : `${count} ghosts`;
}

function Lane({ lane, week, moving }: { readonly lane: GhostLane; readonly week: number; readonly moving: boolean }) {
  const rate = readWeekMean(lane.run, 'REWK', week);
  const ghosts = ghostPlan(rate);
  return (
    <li className={moving ? 'ghost-lane is-moving' : 'ghost-lane'} data-run-id={lane.run.runId} data-ghosts={ghosts.length}>
      <h4>{lane.label}</h4>
      <p className="ghost-text">
        Week {week}: rework re-entering the backlog averages <strong>{fixed1(rate)} PRs/week</strong>{' '}
        <SourceTag source={{ kind: 'run', runId: lane.run.runId, variable: 'REWK', week }} />, which is{' '}
        <span className="ghost-count">{plural(ghosts.length)}</span>.
      </p>
      <svg className="ghost-svg" viewBox={`0 0 ${LOOP.width} ${LOOP.height}`} aria-hidden="true" focusable="false">
        <path className="ghost-arc" d={ARC} />
        <path className="ghost-arrowhead" d="M0 0l-9-4.5v9z" transform={`translate(${LOOP.endX} ${LOOP.baseY}) rotate(${ARRIVAL_DEGREES})`} />
        {ghosts.map((ghost) => (
          <Ghost key={ghost.index} ghost={ghost} moving={moving} />
        ))}
      </svg>
      <div className="ghost-ends" aria-hidden="true">
        <span>Backlog</span>
        <span>Merged</span>
      </div>
    </li>
  );
}

/**
 * Ghost work moving back upstream: one lane for each run, with faint ghosts drifting along the loop from Merged back to the
 * Backlog. A lane holds one ghost for each PR per week of `REWK` (the mean over the chosen week), at one scale in every
 * lane, and says the week, that value with its source, and the count in text, so the motion adds nothing the text lacks.
 * The week control always works. The ghosts move only while playing and never when the user asks for reduced motion.
 */
export function GhostLoop({ lanes }: GhostLoopProps) {
  const [week, setWeek] = useState(PIPELINE_LAST_WEEK);
  const [playing, setPlaying] = useState(true);
  const reduced = usePrefersReducedMotion();
  const weekId = useId();
  const titleId = useId();
  const moving = playing && !reduced;
  return (
    <section id="ghost-work" tabIndex={-1} className="ghost-loop-view" aria-labelledby={titleId}>
      <h3 id={titleId}>
        <span aria-hidden="true">👻 </span>Ghost work moving back to the Backlog
      </h3>
      <p className="muted">
        Ghosts are rework: a defect found after a merge comes back as a new PR. A lane draws one ghost for each PR per week of
        rework, rounded, at the same scale in every lane, so more ghosts means more rework.
      </p>
      <div className="ghost-controls">
        <div className="week-picker">
          <label htmlFor={weekId}>Ghost-work week</label>
          <input
            id={weekId}
            type="range"
            min={0}
            max={PIPELINE_LAST_WEEK}
            step={1}
            value={week}
            onChange={(event) => setWeek(Number(event.target.value))}
            aria-valuetext={`Week ${week} of ${PIPELINE_LAST_WEEK}`}
          />
          <output htmlFor={weekId}>{week}</output>
        </div>
        {reduced ? (
          <p className="small muted">Your system asks for less motion, so the ghosts stay still. The week control changes them.</p>
        ) : (
          <button type="button" className="button" onClick={() => setPlaying(!playing)}>
            {playing ? 'Pause the ghosts' : 'Play the ghosts'}
          </button>
        )}
      </div>
      <ul className="ghost-lanes" data-lanes={lanes.length} aria-label="Ghost work, one lane for each run">
        {lanes.map((lane) => (
          <Lane key={lane.key} lane={lane} week={week} moving={moving} />
        ))}
      </ul>
    </section>
  );
}
