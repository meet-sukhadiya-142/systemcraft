// The database composition root (PLT-08): one line per module schema file. Every CONTRACTS §9 table lives in its owning
// module's file. Primary-key, unique and check-constraint names follow PostgreSQL's own defaults for the DDL there;
// foreign keys keep drizzle-kit's `<table>_<column>_<table>_<column>_fk` names. Names are not contract except
// `jobs_proposal_fk`, and contract check 13 compares definitions, not names. Before any persistent database has applied
// 0000_init.sql, a change regenerates it in place; after that, every change is a new migration (PLT-04).
export * from './editor.js';
export * from './engine.js';
export * from './scenarios.js';
export * from './jobs.js';
export * from './knowledge.js';
