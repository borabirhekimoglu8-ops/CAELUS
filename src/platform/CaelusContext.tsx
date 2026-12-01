import React, { createContext, useContext } from 'react';
import type { BaseContext, CaelusContextValue } from './types';

const CaelusContext = createContext<BaseContext | null>(null);

export const CaelusProvider: React.FC<{
  value: BaseContext;
  children: React.ReactNode;
}> = ({ value, children }) => <CaelusContext.Provider value={value}>{children}</CaelusContext.Provider>;

export function useOptionalCaelus(): BaseContext | null {
  return useContext(CaelusContext);
}

/** Rota seçilmeden de çalışan temel bağlam (Ana Menü brifingi vb.). */
export function useBaseCaelus(): BaseContext {
  const ctx = useContext(CaelusContext);
  if (!ctx) throw new Error('useBaseCaelus yalnızca CaelusProvider içinde kullanılabilir.');
  return ctx;
}

/** Bağlam yoksa gerçek saat. */
export function useNow(): () => Date {
  const ctx = useContext(CaelusContext);
  return ctx ? ctx.now : () => new Date();
}

/** Çekmece ekranları için: rota ve emniyet/hız sonucu garantilidir. */
export function useCaelus(): CaelusContextValue {
  const ctx = useContext(CaelusContext);
  if (!ctx) throw new Error('useCaelus yalnızca CaelusProvider içinde kullanılabilir.');
  if (!ctx.route || !ctx.evalBundle) {
    throw new Error('useCaelus: bu ekran yalnızca rota seçildikten sonra açılabilir.');
  }
  return ctx as CaelusContextValue;
}
