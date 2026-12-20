import { PriceMap } from './schemas.js';
import catalogMeta from '../data/catalog.json' with { type: 'json' };
import families from '../data/families.json' with { type: 'json' };
import tiers from '../data/tiers.json' with { type: 'json' };
import capacity from '../data/capacity.json' with { type: 'json' };
import latency from '../data/latency.json' with { type: 'json' };
import swapMatrix from '../data/swap-matrix.json' with { type: 'json' };
import moves from '../data/moves.json' with { type: 'json' };
import edgeRules from '../data/edge-rules.json' with { type: 'json' };
import assumptions from '../data/assumptions.json' with { type: 'json' };
import priceMapJson from '../data/price-map.json' with { type: 'json' };
import pricing from '../data/pricing/org-chart-2026-12-18.json' with { type: 'json' };
import client from '../data/variants/client.json' with { type: 'json' };
import cdn from '../data/variants/cdn.json' with { type: 'json' };
import apiGateway from '../data/variants/apiGateway.json' with { type: 'json' };
import loadBalancer from '../data/variants/loadBalancer.json' with { type: 'json' };
import compute from '../data/variants/compute.json' with { type: 'json' };
import serverless from '../data/variants/serverless.json' with { type: 'json' };
import worker from '../data/variants/worker.json' with { type: 'json' };
import cache from '../data/variants/cache.json' with { type: 'json' };
import rdbms from '../data/variants/rdbms.json' with { type: 'json' };
import nosql from '../data/variants/nosql.json' with { type: 'json' };
import objectStorage from '../data/variants/objectStorage.json' with { type: 'json' };
import queue from '../data/variants/queue.json' with { type: 'json' };
import external from '../data/variants/external.json' with { type: 'json' };

// `@systemcraft/catalog/data`: the committed catalog, pricing and assumptions data as loadBundles() input. Static JSON
// imports, so the server bundle (tsup) and the image carry the data with the code; nothing reads files at runtime.

export const catalogData: { catalog: unknown; pricing: unknown; assumptions: unknown } = {
  catalog: {
    version: catalogMeta.version,
    families,
    variants: [
      ...client,
      ...cdn,
      ...apiGateway,
      ...loadBalancer,
      ...compute,
      ...serverless,
      ...worker,
      ...cache,
      ...rdbms,
      ...nosql,
      ...objectStorage,
      ...queue,
      ...external,
    ],
    tiers,
    capacity,
    latency,
    swapMatrix,
    moves,
    edgeRules,
  },
  pricing,
  assumptions,
};

/** E1's price map for E4's pricing snapshot (DEV-4 E4-D2-01), validated on import. */
export const priceMap: PriceMap = PriceMap.parse(priceMapJson);
