import { createContext, useContext } from 'react';
import type { CatalogIndex } from './connect';

/** The catalog the canvas renders and edits against. */
export const CanvasCatalogContext = createContext<CatalogIndex | null>(null);

export function useCanvasCatalog(): CatalogIndex | null {
  return useContext(CanvasCatalogContext);
}
