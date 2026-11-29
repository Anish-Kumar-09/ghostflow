import type { CheckedModel } from '@reality-twin/engine';
import type { ParameterSpec, TwinRepo } from '../data/types.ts';
import type { AppLocation, TwinView } from '../router.ts';
import { useLookup } from '../twin/use-lookup.ts';
import { TwinWorkspace } from '../workspace/TwinWorkspace.tsx';
import { LookupFailure, LookupWait } from './LookupView.tsx';

export interface LookupScreenProps {
  readonly repo: string;
  readonly view: TwinView;
  readonly repos: readonly TwinRepo[];
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  readonly navigate: (location: AppLocation) => void;
  readonly onView: (view: TwinView) => void;
  /** Back to the start screen with `repo` kept in the input. */
  readonly onBack: (repo: string) => void;
}

/** A twin address for a repository that is not preloaded: the Lookup, then the same workspace a preloaded twin opens. */
export function LookupScreen({ repo, view, repos, model, parameters, navigate, onView, onBack }: LookupScreenProps) {
  const lookup = useLookup(repo);
  if (lookup.state === 'ready') {
    return (
      <TwinWorkspace
        key={lookup.summary.repo}
        twin={lookup.summary}
        model={model}
        parameters={parameters}
        view={view}
        onView={onView}
        onHome={() => navigate({ screen: 'start' })}
      />
    );
  }
  if (lookup.state === 'error') {
    return <LookupFailure repo={repo} error={lookup.error} onRetry={lookup.retry} onBack={() => onBack(repo)} repos={repos} navigate={navigate} />;
  }
  return (
    <LookupWait
      repo={repo}
      elapsedSeconds={lookup.elapsedSeconds}
      onCancel={() => {
        lookup.cancel();
        onBack(repo);
      }}
      repos={repos}
      navigate={navigate}
    />
  );
}
