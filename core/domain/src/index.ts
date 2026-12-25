// @systemcraft/domain: every cross-module shape, error code and ID rule (CONTRACTS §2–§4).
// Each module transcribes its CONTRACTS §3 section into src/schemas/ with its contract PR.
export const VERSION = '0.0.0';

export * from './aliases.js';
export * from './canonical.js';
export * from './errors.js';
export * from './ids.js';
export * from './pipeline.js';
export * from './pointer.js';
export * from './text.js';
export * from './schemas/index.js';
export * from './stand-ins.js';
export * from './origins.js';
