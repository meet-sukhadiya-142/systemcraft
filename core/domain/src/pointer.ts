// RFC 6901 JSON Pointers (CONTRACTS §2): `~` is escaped as `~0`, `/` as `~1`.

export const escapePointerToken = (token: string): string =>
  token.replaceAll('~', '~0').replaceAll('/', '~1');

export const unescapePointerToken = (token: string): string =>
  token.replaceAll('~1', '/').replaceAll('~0', '~');

/** `['nodes', 0, 'a/b']` → `/nodes/0/a~1b`; the empty path is the whole document, `''`. */
export const toPointer = (path: readonly PropertyKey[]): string =>
  path.map((token) => `/${escapePointerToken(String(token))}`).join('');

export const fromPointer = (pointer: string): string[] => {
  if (pointer === '') return [];
  if (!pointer.startsWith('/')) throw new Error('A JSON Pointer starts with "/"');
  return pointer.slice(1).split('/').map(unescapePointerToken);
};
