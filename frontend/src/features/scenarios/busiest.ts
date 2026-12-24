import type { Regime, ValidResult } from '@systemcraft/domain';
import { regimeOf } from '@/features/results';

const size = (rho: number | 'unbounded') => (rho === 'unbounded' ? Infinity : rho);

/** The busiest nodes by binding utilisation; idle and elastic nodes have none to rank. */
export function busiestNodes(result: ValidResult, regime: Regime, limit = 3) {
  return Object.entries(regimeOf(result, regime).nodes)
    .flatMap(([nodeId, m]) =>
      m.rho === 'not_applicable' || m.health === 'idle' || m.health === 'elastic'
        ? []
        : [{ nodeId, rho: m.rho, health: m.health, dimension: m.binding }],
    )
    .sort((a, b) =>
      size(a.rho) === size(b.rho)
        ? a.nodeId < b.nodeId
          ? -1
          : 1
        : size(b.rho) > size(a.rho)
          ? 1
          : -1,
    )
    .slice(0, limit);
}
