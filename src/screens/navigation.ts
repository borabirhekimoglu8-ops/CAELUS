import { useCallback, useSyncExternalStore } from 'react';
import type { ModuleId } from '../platform/types';

/**
 * Çekmece gezinme durumu (modül içi seçili ekran + dışarıdan "şu ekranı aç" isteği).
 * Kabuk bileşeninden bağımsız tutulur: kabuk yeniden yazılsa bile ekran seçimi korunur.
 */

interface PendingTarget {
  moduleId: ModuleId;
  screenId?: string;
}

const selectedScreen = new Map<string, string>();
let pending: PendingTarget | null = null;
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Ana Menü brifingi gibi dış bileşenler çekmece açtırmak için çağırır. */
export function requestOpen(target: PendingTarget): void {
  pending = target;
  if (target.screenId) selectedScreen.set(target.moduleId, target.screenId);
  emit();
}

/** Kabuk açılırken bekleyen isteği tüketir (tek seferlik). */
export function consumePendingTarget(): PendingTarget | null {
  const t = pending;
  pending = null;
  return t;
}

export function peekPendingTarget(): PendingTarget | null {
  return pending;
}

export function useSelectedScreen(
  moduleId: string
): [string | undefined, (screenId: string) => void] {
  useSyncExternalStore(subscribe, () => version);
  const set = useCallback(
    (screenId: string) => {
      selectedScreen.set(moduleId, screenId);
      emit();
    },
    [moduleId]
  );
  return [selectedScreen.get(moduleId), set];
}

/** Testler için. */
export function resetNavigationState(): void {
  selectedScreen.clear();
  pending = null;
  emit();
}
