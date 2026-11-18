import { EngineProbe } from './toolchain/EngineProbe.tsx';
import type { TwinData } from './data/types.ts';

/** Placeholder until the landing page (task 5). Takes the build-time data as a prop. */
export function App({ data }: { readonly data: TwinData }) {
  return (
    <main>
      <h1>Reality Twin</h1>
      <p>{data.repos.length} preloaded repositories.</p>
      <EngineProbe modelText={data.modelText} />
    </main>
  );
}
