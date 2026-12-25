import type { ArchitectureDoc, InputOrigins } from '@systemcraft/domain';

// Where a value came from is stored by position (`/edges/3/share/write`), so it has to move when the list does.

type Lists = Pick<ArchitectureDoc, 'nodes' | 'edges'>;
const POSITION = /^\/(nodes|edges)\/(\d+)(\/.*)$/;
const NAMED = /^\/(nodes|edges)\/#([^/]+)(\/.*)$/;

const rename = (origins: InputOrigins, to: (pointer: string) => string | null): InputOrigins =>
  Object.fromEntries(
    Object.entries(origins).flatMap(([pointer, origin]) => {
      const next = to(pointer);
      return next === null ? [] : [[next, origin]];
    }),
  );

/** The same origins under each item's ID instead of its position. One without an item is dropped. */
export const originsById = (doc: Lists, origins: InputOrigins): InputOrigins =>
  rename(origins, (pointer) => {
    const [, list, index, rest] = POSITION.exec(pointer) ?? [];
    if (!list) return pointer;
    const item = doc[list as keyof Lists][Number(index)];
    return item ? `/${list}/#${item.id}${rest}` : null;
  });

/** The inverse: back to positions, for the items that are still there. */
export const originsByPosition = (doc: Lists, origins: InputOrigins): InputOrigins =>
  rename(origins, (pointer) => {
    const [, list, id, rest] = NAMED.exec(pointer) ?? [];
    if (!list) return pointer;
    const index = doc[list as keyof Lists].findIndex((item) => item.id === id);
    return index < 0 ? null : `/${list}/${index}${rest}`;
  });

export const movedOrigins = (before: Lists, after: Lists, origins: InputOrigins): InputOrigins =>
  originsByPosition(after, originsById(before, origins));
