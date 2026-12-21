import { AppError, type Bundles, type Knowledge, type PipelineDeps } from '@systemcraft/domain';

// CONTRACTS §8 and DEV-4 §3.5: the PipelineDeps adapter, the only way a pipeline reaches the outside world. E4-D3-01's
// job runner builds it per job (buildDeps(job)), bound to the attempt's ownership. Until then every port is a stub that
// refuses with the task that wires it, so a pipeline run too early fails on a named gap instead of a half-built port.
// CONTRACTS §10 check 11 keeps this file free of type assertions (`consistent-type-assertions: never`).

/** DEV-4 §3.5: the bundles and the knowledge bundle are the only startup singletons, and both are immutable. */
export type JobSingletons = { bundles: Bundles; knowledge: Knowledge };

/** The task that wires each port into this adapter, with the producer it calls (DEV-4 §3.5 and §11). */
const PORT_TASKS = {
  llm: "E4-D3-01 with E4-D3-03 (E3's LLMClient on the server's ledger, span, prompt and cache ports)",
  engine: 'E4-D3-01 (the pool-backed engine port that stores runs)',
  sizing: "E4-D3-01 with E1-D3-04 (E1's sizeAll in the pool)",
  moves: "E4-D4-03 with E1-D4-02 (E1's applyMove)",
  search: "E4-D4-03 with E1-D4-04 (search scopes and E1's enumerator)",
  scenarios: 'E4-D3-04 (the scenario routes as a port)',
  retrieval: 'E4-D2-04 (knowledge v1: retrieve and conceptCatalog)',
  predicates: 'E4-D4-01 (evaluatePredicate bound to the job policy)',
  store: 'E4-D3-01 (proposals, advisor messages and reports)',
  agentStore: 'E4-D4-03 (agent candidates and review findings)',
  span: 'E4-D3-03 (the span writer)',
  checkpoint: 'E4-D3-01 (checkpoints with the remaining allowance)',
};

function notWired(port: string, task: string): AppError {
  return new AppError('E_UNAVAILABLE', `${port} is not wired yet: it arrives with ${task}`);
}

/** An asynchronous port method that rejects. */
function rejects(port: string, task: string): () => Promise<never> {
  return () => Promise.reject(notWired(port, task));
}

/** A synchronous port method (pure in the contract) that throws. */
function throws(port: string, task: string): () => never {
  return () => {
    throw notWired(port, task);
  };
}

/** Every port of PipelineDeps, each refusing with its task; only the startup singletons are real. */
export function stubDeps({ bundles, knowledge }: JobSingletons): PipelineDeps {
  return {
    llm: { call: rejects('llm.call', PORT_TASKS.llm) },
    engine: {
      run: rejects('engine.run', PORT_TASKS.engine),
      validate: rejects('engine.validate', PORT_TASKS.engine),
      explain: rejects('engine.explain', PORT_TASKS.engine),
      getRun: rejects('engine.getRun', PORT_TASKS.engine),
    },
    optimizer: {
      sizeAll: rejects('optimizer.sizeAll', PORT_TASKS.sizing),
      applyMove: throws('optimizer.applyMove', PORT_TASKS.moves),
      declareScope: rejects('optimizer.declareScope', PORT_TASKS.search),
      search: throws('optimizer.search', PORT_TASKS.search),
    },
    scenarios: {
      run: rejects('scenarios.run', PORT_TASKS.scenarios),
      get: rejects('scenarios.get', PORT_TASKS.scenarios),
    },
    knowledge: {
      k: knowledge,
      retrieve: throws('knowledge.retrieve', PORT_TASKS.retrieval),
      conceptCatalog: throws('knowledge.conceptCatalog', PORT_TASKS.retrieval),
      evaluatePredicate: throws('knowledge.evaluatePredicate', PORT_TASKS.predicates),
    },
    bundles,
    store: {
      saveCandidate: rejects('store.saveCandidate', PORT_TASKS.agentStore),
      saveReport: rejects('store.saveReport', PORT_TASKS.store),
      saveAdvisorMessage: rejects('store.saveAdvisorMessage', PORT_TASKS.store),
      saveFindings: rejects('store.saveFindings', PORT_TASKS.agentStore),
      saveProposal: rejects('store.saveProposal', PORT_TASKS.store),
    },
    span: { start: rejects('span.start', PORT_TASKS.span) },
    checkpoint: {
      load: rejects('checkpoint.load', PORT_TASKS.checkpoint),
      save: rejects('checkpoint.save', PORT_TASKS.checkpoint),
    },
  };
}
