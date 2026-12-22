// The formulas the reference page lists (CONTRACTS §5.3 `/api/reference`), each tied to its ARCHITECTURE
// section. Module 02's tools/docs-gen will generate this list; until then it is kept here by hand.
export const REFERENCE_FORMULAS = [
  {
    formulaId: 'load.clientSeed',
    title: 'Client reads and writes',
    expression: 'reads = R·share·r; writes = R·share·(1 − r)',
    section: 'A§8.4',
  },
  {
    formulaId: 'load.cacheMiss',
    title: 'Cache misses sent to the store',
    expression: 'misses = reads·(1 − h)',
    section: 'A§8.4',
  },
  {
    formulaId: 'load.retries',
    title: 'Attempts per call on a sync edge',
    expression: 'A = 1 + p + p² + … + pⁿ',
    section: 'A§8.4',
  },
  {
    formulaId: 'util.pool',
    title: 'Instance pool utilisation',
    expression: 'ρ = λ / (replicas × capacity per replica)',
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
    formulaId: 'latency.erlangC',
    title: 'Queueing wait (M/M/c)',
    expression: 'C = B / (1 − ρ(1 − B)); Wq = C·S / (c(1 − ρ))',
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
    formulaId: 'ceiling.breaksAt',
    title: 'Breaks at',
    expression: 'breaksAt = 0.95 / β, β = ρ per entry RPS; the minimum over components',
    section: 'A§8.10',
  },
];
