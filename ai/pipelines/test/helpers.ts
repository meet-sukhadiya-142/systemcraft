import { readFileSync } from 'node:fs';
import { defaultRawBundles, loadBundles } from '@systemcraft/catalog';
import { architectureDocSchema, type ArchitectureDoc, type Bundles } from '@systemcraft/domain';

const loaded = loadBundles(defaultRawBundles());
if (!loaded.ok) throw new Error('bundles failed to load');
export const bundles: Bundles = loaded.bundles;

const domain = new URL('../../../core/domain/fixtures/api/', import.meta.url);
export const apiFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, domain), 'utf8'));

export const SYSTEMS = ['i1', 'b3', 'b4', 'b5', 'b6'] as const;
export type SystemId = (typeof SYSTEMS)[number];
export const seed = (id: SystemId): ArchitectureDoc =>
  architectureDocSchema.parse(apiFixture(`architecture-doc.${id}.json`));
