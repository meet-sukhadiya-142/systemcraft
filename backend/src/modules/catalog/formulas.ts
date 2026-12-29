// The formulas the reference page lists (CONTRACTS §5.3 `/api/reference`), each tied to its ARCHITECTURE
// section. Module 02's tools/docs-gen will generate this list; until then it is kept here by hand. Every
// formula ID the engine writes into a derivation has a row here, so the inspector's formula link always
// resolves (formulas.test.ts walks them).
export const REFERENCE_FORMULAS = [
  {
    formulaId: 'seed.client',
    title: 'Client reads and writes',
    expression: 'reads = R·share·r; writes = R·share·(1 − r)',
    section: 'A§8.4',
  },
  {
    formulaId: 'route.split',
    title: 'Traffic routed along an edge',
    expression: 'edge reads = source reads × calls; Σ inbound = node load',
    section: 'A§8.4',
  },
  {
    formulaId: 'route.fanout',
    title: 'Fan-out edge',
    expression: 'every target receives the full source flow × calls',
    section: 'A§8.4',
  },
  {
    formulaId: 'route.attempts',
    title: 'Attempts per call on a sync edge',
    expression: 'A = 1 + p + p² + … + pⁿ; edge flow × calls × A',
    section: 'A§8.4',
  },
  {
    formulaId: 'load.cacheMiss',
    title: 'Cache misses sent to the store',
    expression: 'misses = reads·(1 − h)',
    section: 'A§8.5',
  },
  {
    formulaId: 'cache.ops',
    title: 'Cache operations',
    expression: 'ops = lookups + fills + write operations; ρ = ops ÷ ops capacity',
    section: 'A§8.5',
  },
  {
    formulaId: 'queue.fluid',
    title: 'Queue backlog (fluid model)',
    expression: 'Q′ = max(0, Q + (m − μ)Δ) over the month',
    section: 'A§8.6',
  },
  {
    formulaId: 'queue.age',
    title: 'Oldest message age',
    expression: 'A = peak backlog ÷ μ',
    section: 'A§8.6',
  },
  {
    formulaId: 'queue.drain',
    title: 'Steady drain utilisation',
    expression: 'ρ = arrivals ÷ drain rate μ',
    section: 'A§8.6',
  },
  {
    formulaId: 'queue.batchWindow',
    title: 'Batch drained within its window',
    expression: 'ρ = (batch + other arrivals in the window) ÷ W ÷ consumer rate',
    section: 'A§8.6',
  },
  {
    formulaId: 'util.law',
    title: 'Utilisation law',
    expression: 'ρ = λ ÷ capacity (per dimension; the largest binds)',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.pool',
    title: 'Instance pool utilisation',
    expression: 'ρ = λ ÷ (replicas × capacity per replica)',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.autoscale',
    title: 'Autoscaled instance count',
    expression: 'replicas = clamp(⌈λ ÷ (per-instance RPS × target)⌉, min, max)',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.lbTier',
    title: 'Load balancer or gateway tier',
    expression: 'ρ = λ ÷ tier RPS',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.connections',
    title: 'Database connections',
    expression: 'ρ = client connections ÷ max_connections',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.limiter',
    title: 'Rate limiter admission',
    expression: 'ρ = offered ÷ limit; admitted = min(offered, limit)',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.concurrency',
    title: 'Function concurrency',
    expression: 'N = (λ ÷ batch) × duration ÷ 1,000; ρ = N ÷ concurrency limit',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.requestUnits',
    title: 'Table request units',
    expression: 'ρ = reads × RRU per read ÷ table limit (writes alike with WRU)',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.hotPartition',
    title: 'Hot partition',
    expression: 'ρ = hot-key share × request units ÷ partition limit',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.partitioned',
    title: 'Partitioned stream processing',
    expression: 'ρ = λ ÷ (min(parallelism, partitions) × records/s per subtask)',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.bufferQuota',
    title: 'Buffer or stream quota',
    expression: 'ρ = rate ÷ quota',
    section: 'A§8.7',
  },
  {
    formulaId: 'cap.batchWindow',
    title: 'Batch processing window',
    expression: 'ρ = (V ÷ W) ÷ (units × records/s per unit)',
    section: 'A§8.7',
  },
  {
    formulaId: 'search.knnMemory',
    title: 'Vector search graph memory',
    expression: 'ρ = 1.1 × (4d + 8m) × vectors ÷ nodes ÷ k-NN graph memory',
    section: 'A§8.7',
  },
  {
    formulaId: 'util.primaryReplica',
    title: 'Primary utilisation',
    expression: 'λw/μw + λr/μr',
    section: 'A§8.7',
  },
  {
    formulaId: 'health.thresholds',
    title: 'Health from utilisation',
    expression: 'Healthy ρ < 0.70 · Warning 0.70 ≤ ρ ≤ 0.95 · Critical ρ > 0.95',
    section: 'A§8.7',
  },
  {
    formulaId: 'ceiling.beta',
    title: 'Breaks at',
    expression:
      'breaksAt = (0.95 − v₀) ÷ β, β = ρ per entry RPS above the floor v₀; the minimum over components',
    section: 'A§8.7',
  },
  {
    formulaId: 'latency.chartBase',
    title: 'Service time',
    expression: 'S = 1,000 × c ÷ capacity',
    section: 'A§8.8',
  },
  {
    formulaId: 'latency.erlangC',
    title: 'Queueing wait (M/M/c)',
    expression: 'C = B / (1 − ρ(1 − B)); Wq = C·S / (c(1 − ρ))',
    section: 'A§8.8',
  },
  {
    formulaId: 'latency.node',
    title: 'Component latency',
    expression: 'L = base latency + Wq (read and write)',
    section: 'A§8.8',
  },
  {
    formulaId: 'latency.path',
    title: 'Path latency',
    expression: 'T(v) = L(v) + AGG(attempts × calls × (hop + T(target)))',
    section: 'A§8.8',
  },
  {
    formulaId: 'cost.line',
    title: 'Cost line',
    expression:
      'micro-USD = round_half_even(quantity × unit price × 10⁶), tiers walked once per project',
    section: 'A§8.9',
  },
  {
    formulaId: 'cost.egress',
    title: 'Internet egress',
    expression: 'GB = read RPS × payload KB × 2,628,000 / 2²⁰',
    section: 'A§8.9',
  },
  {
    formulaId: 'cost.tiers',
    title: 'Monthly total',
    expression: 'Σ cost lines (tiers walked once per project); compared with the budget',
    section: 'A§8.9',
  },
  {
    formulaId: 'verdict.overall',
    title: 'Verdict',
    expression: 'any FAIL → INFEASIBLE; else any UNAVAILABLE → UNAVAILABLE; else FEASIBLE',
    section: 'A§8.10',
  },
];
