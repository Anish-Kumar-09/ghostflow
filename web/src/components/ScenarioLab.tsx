import { useId } from 'react';
import type { ParameterSpec } from '@reality-twin/api/shared/parameters';
import type { PresetDef } from '../data/types.ts';
import {
  calibratedOutsideRange,
  controlProblem,
  formatControl,
  isSwitch,
  matchesPreset,
  type Controls,
} from '../twin/controls.ts';

export interface ScenarioLabProps {
  readonly parameters: readonly ParameterSpec[];
  readonly presets: readonly PresetDef[];
  readonly controls: Controls;
  readonly calibrated: Controls;
  /** A sentence about the last change that was refused, or null. */
  readonly problem: string | null;
  readonly onPreset: (preset: PresetDef) => void;
  /** Called only with a value the lever accepts. A refused value is reported through `onProblem`. */
  readonly onChange: (name: string, value: number) => void;
  readonly onProblem: (message: string) => void;
  readonly onReset: () => void;
}

interface ControlRowProps {
  readonly spec: ParameterSpec;
  readonly value: number;
  readonly calibrated: number | undefined;
  readonly outside: boolean;
  readonly onChange: (name: string, value: number) => void;
  readonly onProblem: (message: string) => void;
}

function ControlRow({ spec, value, calibrated, outside, onChange, onProblem }: ControlRowProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const accept = (raw: number) => {
    const reason = controlProblem(spec, raw);
    if (reason === null) onChange(spec.name, raw);
    else onProblem(reason);
  };
  return (
    <div className="control">
      <div className="control-head">
        <label htmlFor={id}>{spec.label}</label>
        <output htmlFor={id} className="control-value">
          {formatControl(spec, value)}
        </output>
      </div>
      {isSwitch(spec) ? (
        <label className="switch">
          <input
            id={id}
            type="checkbox"
            role="switch"
            checked={value === 1}
            onChange={(event) => accept(event.target.checked ? 1 : 0)}
            aria-describedby={hintId}
          />
          <span>{value === 1 ? 'On' : 'Off'}</span>
        </label>
      ) : (
        <input
          id={id}
          type="range"
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={outside ? spec.min : value}
          disabled={outside}
          onChange={(event) => accept(Number(event.target.value))}
          aria-valuetext={formatControl(spec, value)}
          aria-describedby={hintId}
        />
      )}
      <p id={hintId} className="small muted">
        {calibrated === undefined ? '' : `Calibrated: ${formatControl(spec, calibrated)}. `}
        Range {spec.min} to {spec.max}
        {spec.integer ? ', whole numbers' : ''}.
        {outside ? ' The calibrated value is outside this range, so this lever is fixed for this team.' : ''}
      </p>
    </div>
  );
}

/** The four presets, one control for each Scenario_Constant with its calibrated value beside it, and a reset. */
export function ScenarioLab({ parameters, presets, controls, calibrated, problem, onPreset, onChange, onProblem, onReset }: ScenarioLabProps) {
  return (
    <div className="lab">
      <div role="group" aria-label="Presets" className="presets">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="button"
            aria-pressed={matchesPreset(controls, calibrated, preset)}
            onClick={() => onPreset(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="controls">
        {parameters.map((spec) => (
          <ControlRow
            key={spec.name}
            spec={spec}
            value={controls[spec.name] ?? spec.min}
            calibrated={calibrated[spec.name]}
            outside={calibratedOutsideRange(spec, calibrated)}
            onChange={onChange}
            onProblem={onProblem}
          />
        ))}
      </div>
      <div className="lab-actions">
        <button type="button" className="button" onClick={onReset}>
          Reset to the calibrated values
        </button>
        <p role="status" className={problem === null ? 'visually-hidden' : 'problem'}>
          {problem ?? ''}
        </p>
      </div>
    </div>
  );
}
