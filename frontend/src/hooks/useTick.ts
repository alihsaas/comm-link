import { useEffect, useState } from 'react';

/** Custom hook that triggers a re-render every second.
 * Useful for countdown timers and time-dependent UI updates. */
export function useTick(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, []);
}