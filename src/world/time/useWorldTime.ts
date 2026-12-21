import { useSyncExternalStore } from 'react';
import { worldClock, type WorldClock, type WorldTime } from './worldTime';

export function useWorldTime(clock: WorldClock = worldClock): WorldTime {
  return useSyncExternalStore(clock.subscribe, clock.get, clock.get);
}
