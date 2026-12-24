import { readdirSync, readFileSync } from 'node:fs';
import type { RawKnowledge } from '../src/load.js';

// Reads the knowledge data straight from disk, so tests and the `cards:check` CLI see every card file, including
// one the static imports in src/raw.ts do not list yet (the CI test compares the two).

const json = (url: URL): unknown => JSON.parse(readFileSync(url, 'utf8'));

export function listJson(dir: URL): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
}

export function rawFromDisk(root = new URL('../data/', import.meta.url)): RawKnowledge {
  const file = (name: string) => json(new URL(name, root));
  const each = (dir: string) => listJson(new URL(dir, root)).map((name) => file(`${dir}${name}`));
  return {
    bundle: file('bundle.json'),
    traits: file('traits.json'),
    rules: file('rules.json'),
    capabilities: file('capabilities.json'),
    profiles: file('profiles.json'),
    checklist: file('checklist.json'),
    judgement: file('judgement.json'),
    dimensionSets: file('dimension-sets.json'),
    referenceSystems: each('reference/'),
    cards: [...each('cards/component/'), ...each('cards/pattern/')],
  };
}
