// @systemcraft/llm: the only package that talks to a model (A§4.4 rule 3, DEV-3 §2): the organisers' gateway, or the
// OpenAI API for local testing (LLM_PROVIDER, config.ts). In-memory ports for tests and local tools live in
// '@systemcraft/llm/test-support'.
export const VERSION = '0.0.0';

export * from './port.js';
export * from './routes.js';
export * from './config.js';
export * from './tokens.js';
export * from './budget.js';
export * from './cache-key.js';
export * from './client.js';
export * from './transports/fixture.js';
export * from './transports/direct.js';
export * from './provider.js';
