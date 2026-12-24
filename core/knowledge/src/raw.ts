import {
  requirementSpecSchema,
  type RequirementSpec,
  type TraitId,
  traitIdSchema,
} from '@systemcraft/domain';
import { z } from 'zod';
import { type KnowledgeLoad, loadKnowledge, type RawKnowledge } from './load.js';
import bundle from '../data/bundle.json' with { type: 'json' };
import traits from '../data/traits.json' with { type: 'json' };
import rules from '../data/rules.json' with { type: 'json' };
import capabilities from '../data/capabilities.json' with { type: 'json' };
import profiles from '../data/profiles.json' with { type: 'json' };
import checklist from '../data/checklist.json' with { type: 'json' };
import judgement from '../data/judgement.json' with { type: 'json' };
import dimensionSets from '../data/dimension-sets.json' with { type: 'json' };
import samples from '../data/samples.json' with { type: 'json' };
import refB3 from '../data/reference/b3.json' with { type: 'json' };
import refB4 from '../data/reference/b4.json' with { type: 'json' };
import refB5 from '../data/reference/b5.json' with { type: 'json' };
import refB6 from '../data/reference/b6.json' with { type: 'json' };
import refI1 from '../data/reference/i1.json' with { type: 'json' };
import componentApiGateway from '../data/cards/component/apiGateway.json' with { type: 'json' };
import componentCache from '../data/cards/component/cache.json' with { type: 'json' };
import componentCdn from '../data/cards/component/cdn.json' with { type: 'json' };
import componentClient from '../data/cards/component/client.json' with { type: 'json' };
import componentCompute from '../data/cards/component/compute.json' with { type: 'json' };
import componentExternal from '../data/cards/component/external.json' with { type: 'json' };
import componentLoadBalancer from '../data/cards/component/loadBalancer.json' with { type: 'json' };
import componentNosql from '../data/cards/component/nosql.json' with { type: 'json' };
import componentObjectStorage from '../data/cards/component/objectStorage.json' with { type: 'json' };
import componentQueue from '../data/cards/component/queue.json' with { type: 'json' };
import componentRdbms from '../data/cards/component/rdbms.json' with { type: 'json' };
import componentServerless from '../data/cards/component/serverless.json' with { type: 'json' };
import componentSource from '../data/cards/component/source.json' with { type: 'json' };
import componentStream from '../data/cards/component/stream.json' with { type: 'json' };
import componentWorker from '../data/cards/component/worker.json' with { type: 'json' };
import patternAdmissionControl from '../data/cards/pattern/admission-control.json' with { type: 'json' };
import patternAsyncNotifications from '../data/cards/pattern/async-notifications.json' with { type: 'json' };
import patternBatchIngestion from '../data/cards/pattern/batch-ingestion.json' with { type: 'json' };
import patternCacheAside from '../data/cards/pattern/cache-aside.json' with { type: 'json' };
import patternCdnCacheableReads from '../data/cards/pattern/cdn-cacheable-reads.json' with { type: 'json' };
import patternCircuitBreaker from '../data/cards/pattern/circuit-breaker.json' with { type: 'json' };
import patternClaimCheck from '../data/cards/pattern/claim-check.json' with { type: 'json' };
import patternConditionalWrites from '../data/cards/pattern/conditional-writes.json' with { type: 'json' };
import patternDlqRedrive from '../data/cards/pattern/dlq-redrive.json' with { type: 'json' };
import patternHotKeySharding from '../data/cards/pattern/hot-key-sharding.json' with { type: 'json' };
import patternIdempotencyKeys from '../data/cards/pattern/idempotency-keys.json' with { type: 'json' };
import patternMeteringPipeline from '../data/cards/pattern/metering-pipeline.json' with { type: 'json' };
import patternMultiAz from '../data/cards/pattern/multi-az.json' with { type: 'json' };
import patternOutboxSaga from '../data/cards/pattern/outbox-saga.json' with { type: 'json' };
import patternPerTenantRateLimits from '../data/cards/pattern/per-tenant-rate-limits.json' with { type: 'json' };
import patternProvisionedCapacity from '../data/cards/pattern/provisioned-capacity.json' with { type: 'json' };
import patternQueueLoadLevelling from '../data/cards/pattern/queue-load-levelling.json' with { type: 'json' };
import patternReadReplicas from '../data/cards/pattern/read-replicas.json' with { type: 'json' };
import patternScheduledPrewarm from '../data/cards/pattern/scheduled-prewarm.json' with { type: 'json' };
import patternSchedulerWorker from '../data/cards/pattern/scheduler-worker.json' with { type: 'json' };
import patternSearchIndex from '../data/cards/pattern/search-index.json' with { type: 'json' };
import patternServerlessSpiky from '../data/cards/pattern/serverless-spiky.json' with { type: 'json' };
import patternStreamIngestion from '../data/cards/pattern/stream-ingestion.json' with { type: 'json' };
import patternTenantIsolation from '../data/cards/pattern/tenant-isolation.json' with { type: 'json' };

// The committed knowledge data, bundled by static imports so the browser worker and the server load the same bytes.
// Generated from the data folder; the knowledge CI test fails when a data file is missing here.

export function defaultRawKnowledge(): RawKnowledge {
  return {
    bundle,
    traits,
    rules,
    capabilities,
    profiles,
    checklist,
    judgement,
    dimensionSets,
    referenceSystems: [refB3, refB4, refB5, refB6, refI1],
    cards: [
      componentApiGateway,
      componentCache,
      componentCdn,
      componentClient,
      componentCompute,
      componentExternal,
      componentLoadBalancer,
      componentNosql,
      componentObjectStorage,
      componentQueue,
      componentRdbms,
      componentServerless,
      componentSource,
      componentStream,
      componentWorker,
      patternAdmissionControl,
      patternAsyncNotifications,
      patternBatchIngestion,
      patternCacheAside,
      patternCdnCacheableReads,
      patternCircuitBreaker,
      patternClaimCheck,
      patternConditionalWrites,
      patternDlqRedrive,
      patternHotKeySharding,
      patternIdempotencyKeys,
      patternMeteringPipeline,
      patternMultiAz,
      patternOutboxSaga,
      patternPerTenantRateLimits,
      patternProvisionedCapacity,
      patternQueueLoadLevelling,
      patternReadReplicas,
      patternScheduledPrewarm,
      patternSchedulerWorker,
      patternSearchIndex,
      patternServerlessSpiky,
      patternStreamIngestion,
      patternTenantIsolation,
    ],
  };
}

let cached: KnowledgeLoad | undefined;

/** The validated default bundle, loaded once per process (immutable). */
export function loadDefaultKnowledge(): KnowledgeLoad {
  cached ??= loadKnowledge(defaultRawKnowledge());
  return cached;
}

export interface SampleRequirement {
  spec: RequirementSpec;
  traits: TraitId[];
}

/**
 * The confirmed requirement each seeded sample carries (module 10 §2.9, `source: 'sample'`): the domain, the
 * Appendix B traits and the must-capabilities from each design's coverage check. I1 and B10-01 have none (GD-22).
 */
export const SAMPLE_REQUIREMENTS: Readonly<Record<string, SampleRequirement>> = z
  .record(
    z.string(),
    z.strictObject({ spec: requirementSpecSchema, traits: z.array(traitIdSchema) }),
  )
  .parse(samples);
