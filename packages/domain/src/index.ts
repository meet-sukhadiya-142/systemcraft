// @systemcraft/domain: the contracts-v1 types (CONTRACTS.md §2–§8). Every other package imports its shapes from here.
export const VERSION = '1.1.0';

export * from './ids.js';
export * from './canonical.js';
export * from './text.js';
export * from './pointer.js';
export * from './errors.js';
export * from './schemas/common.js';
export * from './schemas/graph.js';
export * from './schemas/catalog.js';
export * from './schemas/results.js';
export * from './schemas/knowledge.js';
export * from './schemas/optimizer.js';
export * from './schemas/scenarios.js';
export * from './schemas/ai.js';
export * from './schemas/jobs.js';
export * from './schemas/api.js';
export * from './interfaces.js';
export * from './llm-schema-check.js';
