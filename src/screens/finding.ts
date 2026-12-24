import { createContext, useContext, useEffect } from 'react';

/** What a module screen has found out, in words: on a page of the horizon design it stands in the sky. */
export interface Finding {
  readonly title: string;
  readonly lead: string;
}

export const FindingContext = createContext<((finding: Finding | null) => void) | null>(null);

/** Whether the screen stands on a page of the horizon design, and not in the old drawer. */
export const useOnPage = (): boolean => useContext(FindingContext) !== null;

/** Says the screen's answer on its page; in the old drawer nothing hears it. */
export function useFinding({ title, lead }: Finding): void {
  const say = useContext(FindingContext);
  useEffect(() => {
    say?.({ title, lead });
    return () => say?.(null);
  }, [say, title, lead]);
}
