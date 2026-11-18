import { useEffect, useState } from 'react';
import { fetchAvailability } from '../api-client.ts';

/**
 * Whether the AI functions are configured: `null` while the check runs, then true or false. With `enabled` false the hook
 * makes no request at all and answers false (the judge path runs with no request except static files).
 */
export function useAiAvailable(enabled: boolean): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(enabled ? null : false);
  useEffect(() => {
    if (!enabled) {
      setAvailable(false);
      return undefined;
    }
    let live = true;
    void fetchAvailability().then((answer) => {
      if (live) setAvailable(answer);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? available : false;
}
