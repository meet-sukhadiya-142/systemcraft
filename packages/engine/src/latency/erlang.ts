// A§8.8 Erlang C without factorials or pow: Erlang B by recursion (B₀ = 1, Bₖ = a·Bₖ₋₁ ÷ (k + a·Bₖ₋₁)), then
// C = B_c ÷ (1 − ρ·(1 − B_c)) and W_q = C·S̄ ÷ (c·(1 − ρ)). Multi-class: S̄ = Σλₖ·Sₖ ÷ Σλₖ, a = Σλₖ·Sₖ ÷ 1,000.
// Utilisation ≥ 1 is 'unstable': no finite latency.

export type Queueing = { rho: number; waitMs: number | 'unstable' };

export function erlangWait(
  servers: number,
  lambdas: readonly number[],
  serviceMs: readonly number[],
): Queueing {
  let arrivals = 0;
  let work = 0;
  for (let index = 0; index < lambdas.length; index += 1) {
    const lambda = lambdas[index] ?? 0;
    arrivals += lambda;
    work += lambda * (serviceMs[index] ?? 0);
  }
  if (arrivals <= 0) {
    return { rho: 0, waitMs: 0 };
  }
  const offered = work / 1000;
  const rho = offered / servers;
  if (rho >= 1) {
    return { rho, waitMs: 'unstable' };
  }
  const meanService = work / arrivals;
  let blocking = 1;
  for (let k = 1; k <= servers; k += 1) {
    blocking = (offered * blocking) / (k + offered * blocking);
    if (blocking === 0) {
      break;
    }
  }
  const waitProbability = blocking / (1 - rho * (1 - blocking));
  return { rho, waitMs: (waitProbability * meanService) / (servers * (1 - rho)) };
}
