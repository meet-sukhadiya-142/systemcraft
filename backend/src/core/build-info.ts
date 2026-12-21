// The image stamps these at build time (tsup `define`, from BUILD_SHA and BUILD_TIME); from source they are absent.
declare const __BUILD_SHA__: string | undefined;
declare const __BUILT_AT__: string | undefined;

export type BuildInfo = { sha: string; builtAt: string };

export function buildInfo(startedAt: Date): BuildInfo {
  return {
    sha: typeof __BUILD_SHA__ === 'string' && __BUILD_SHA__ !== '' ? __BUILD_SHA__ : 'dev',
    builtAt:
      typeof __BUILT_AT__ === 'string' && __BUILT_AT__ !== ''
        ? __BUILT_AT__
        : startedAt.toISOString(),
  };
}
