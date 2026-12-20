// @systemcraft/engine: the pure deterministic engine (A§8). CONTRACTS §8 signatures.
export { ENGINE_VERSION, ENGINE_VERSION as VERSION } from './version.js';
export { canonicalise } from './canonical/canonicalise.js';
export { evaluate } from './evaluate.js';
export { explain } from './derivations/explain.js';
export { validate } from './validate/validate.js';
export { erlangWait } from './latency/erlang.js';
