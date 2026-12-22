import { createContext, useContext } from 'react';
import type { CatalogIndex } from './catalog';

export const CatalogContext = createContext<CatalogIndex | null>(null);

export function useCatalogIndex(): CatalogIndex {
  const index = useContext(CatalogContext);
  if (!index) throw new Error('useCatalogIndex needs a CatalogContext provider');
  return index;
}
