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
import componentDns from '../data/cards/component/dns.json' with { type: 'json' };
import componentLoadBalancer from '../data/cards/component/loadBalancer.json' with { type: 'json' };
import componentNosql from '../data/cards/component/nosql.json' with { type: 'json' };
import componentObjectStorage from '../data/cards/component/objectStorage.json' with { type: 'json' };
import componentPubsub from '../data/cards/component/pubsub.json' with { type: 'json' };
import componentQueue from '../data/cards/component/queue.json' with { type: 'json' };
import componentRdbms from '../data/cards/component/rdbms.json' with { type: 'json' };
import componentRealtime from '../data/cards/component/realtime.json' with { type: 'json' };
import componentSearch from '../data/cards/component/search.json' with { type: 'json' };
import componentServerless from '../data/cards/component/serverless.json' with { type: 'json' };
import componentSource from '../data/cards/component/source.json' with { type: 'json' };
import componentStream from '../data/cards/component/stream.json' with { type: 'json' };
import componentStreamProcessor from '../data/cards/component/streamProcessor.json' with { type: 'json' };
import componentWaf from '../data/cards/component/waf.json' with { type: 'json' };
import componentWorker from '../data/cards/component/worker.json' with { type: 'json' };
import patternAcidTransactionsIsolation from '../data/cards/pattern/acid-transactions-isolation.json' with { type: 'json' };
import patternAdmissionControl from '../data/cards/pattern/admission-control.json' with { type: 'json' };
import patternApiGatewayEdgeConcerns from '../data/cards/pattern/api-gateway-edge-concerns.json' with { type: 'json' };
import patternApiStyleChoice from '../data/cards/pattern/api-style-choice.json' with { type: 'json' };
import patternAsyncNotifications from '../data/cards/pattern/async-notifications.json' with { type: 'json' };
import patternAsyncRequestReply from '../data/cards/pattern/async-request-reply.json' with { type: 'json' };
import patternAvailabilityMath from '../data/cards/pattern/availability-math.json' with { type: 'json' };
import patternBackupAndRestore from '../data/cards/pattern/backup-and-restore.json' with { type: 'json' };
import patternBatchIngestion from '../data/cards/pattern/batch-ingestion.json' with { type: 'json' };
import patternBatchOrStreamChoice from '../data/cards/pattern/batch-or-stream-choice.json' with { type: 'json' };
import patternBloomFilterLookups from '../data/cards/pattern/bloom-filter-lookups.json' with { type: 'json' };
import patternBottleneckFirstScaling from '../data/cards/pattern/bottleneck-first-scaling.json' with { type: 'json' };
import patternBulkheadIsolation from '../data/cards/pattern/bulkhead-isolation.json' with { type: 'json' };
import patternCacheAside from '../data/cards/pattern/cache-aside.json' with { type: 'json' };
import patternCacheEvictionAndStampede from '../data/cards/pattern/cache-eviction-and-stampede.json' with { type: 'json' };
import patternCacheWritePolicies from '../data/cards/pattern/cache-write-policies.json' with { type: 'json' };
import patternCdnCacheKeysAndOriginShield from '../data/cards/pattern/cdn-cache-keys-and-origin-shield.json' with { type: 'json' };
import patternCdnCacheableReads from '../data/cards/pattern/cdn-cacheable-reads.json' with { type: 'json' };
import patternChangeDataCapture from '../data/cards/pattern/change-data-capture.json' with { type: 'json' };
import patternChatDeliveryAndPresence from '../data/cards/pattern/chat-delivery-and-presence.json' with { type: 'json' };
import patternCircuitBreaker from '../data/cards/pattern/circuit-breaker.json' with { type: 'json' };
import patternClaimCheck from '../data/cards/pattern/claim-check.json' with { type: 'json' };
import patternCompetingConsumers from '../data/cards/pattern/competing-consumers.json' with { type: 'json' };
import patternConditionalWrites from '../data/cards/pattern/conditional-writes.json' with { type: 'json' };
import patternConnectionSetupAndProtocols from '../data/cards/pattern/connection-setup-and-protocols.json' with { type: 'json' };
import patternDataSharding from '../data/cards/pattern/data-sharding.json' with { type: 'json' };
import patternDatabaseModelSelection from '../data/cards/pattern/database-model-selection.json' with { type: 'json' };
import patternDirectUploadPresignedUrl from '../data/cards/pattern/direct-upload-presigned-url.json' with { type: 'json' };
import patternDisasterRecoveryStrategies from '../data/cards/pattern/disaster-recovery-strategies.json' with { type: 'json' };
import patternDistributedJobScheduler from '../data/cards/pattern/distributed-job-scheduler.json' with { type: 'json' };
import patternDistributedTracing from '../data/cards/pattern/distributed-tracing.json' with { type: 'json' };
import patternDlqRedrive from '../data/cards/pattern/dlq-redrive.json' with { type: 'json' };
import patternEventDrivenArchitecture from '../data/cards/pattern/event-driven-architecture.json' with { type: 'json' };
import patternFeedFanoutStrategies from '../data/cards/pattern/feed-fanout-strategies.json' with { type: 'json' };
import patternGeospatialIndex from '../data/cards/pattern/geospatial-index.json' with { type: 'json' };
import patternHealthChecksFailover from '../data/cards/pattern/health-checks-failover.json' with { type: 'json' };
import patternHotKeySharding from '../data/cards/pattern/hot-key-sharding.json' with { type: 'json' };
import patternIdempotencyKeys from '../data/cards/pattern/idempotency-keys.json' with { type: 'json' };
import patternIdempotencyServerHandling from '../data/cards/pattern/idempotency-server-handling.json' with { type: 'json' };
import patternL4L7LoadBalancing from '../data/cards/pattern/l4-l7-load-balancing.json' with { type: 'json' };
import patternLatencyThroughputFundamentals from '../data/cards/pattern/latency-throughput-fundamentals.json' with { type: 'json' };
import patternLeaderElectionLocks from '../data/cards/pattern/leader-election-locks.json' with { type: 'json' };
import patternLoadBalancingAlgorithms from '../data/cards/pattern/load-balancing-algorithms.json' with { type: 'json' };
import patternMaterializedView from '../data/cards/pattern/materialized-view.json' with { type: 'json' };
import patternMediaStreamingDelivery from '../data/cards/pattern/media-streaming-delivery.json' with { type: 'json' };
import patternMeteringPipeline from '../data/cards/pattern/metering-pipeline.json' with { type: 'json' };
import patternMicroserviceBoundariesAndData from '../data/cards/pattern/microservice-boundaries-and-data.json' with { type: 'json' };
import patternMultiAz from '../data/cards/pattern/multi-az.json' with { type: 'json' };
import patternNotificationChannelPipeline from '../data/cards/pattern/notification-channel-pipeline.json' with { type: 'json' };
import patternOutboxSaga from '../data/cards/pattern/outbox-saga.json' with { type: 'json' };
import patternPerTenantRateLimits from '../data/cards/pattern/per-tenant-rate-limits.json' with { type: 'json' };
import patternProvisionedCapacity from '../data/cards/pattern/provisioned-capacity.json' with { type: 'json' };
import patternPubsubFanout from '../data/cards/pattern/pubsub-fanout.json' with { type: 'json' };
import patternPushVsPullDelivery from '../data/cards/pattern/push-vs-pull-delivery.json' with { type: 'json' };
import patternQueueLoadLevelling from '../data/cards/pattern/queue-load-levelling.json' with { type: 'json' };
import patternRateLimitingAlgorithms from '../data/cards/pattern/rate-limiting-algorithms.json' with { type: 'json' };
import patternReadConsistencyChoice from '../data/cards/pattern/read-consistency-choice.json' with { type: 'json' };
import patternReadReplicas from '../data/cards/pattern/read-replicas.json' with { type: 'json' };
import patternReservationHoldExpiry from '../data/cards/pattern/reservation-hold-expiry.json' with { type: 'json' };
import patternScheduledPrewarm from '../data/cards/pattern/scheduled-prewarm.json' with { type: 'json' };
import patternSchedulerWorker from '../data/cards/pattern/scheduler-worker.json' with { type: 'json' };
import patternSearchIndex from '../data/cards/pattern/search-index.json' with { type: 'json' };
import patternSecondaryIndexes from '../data/cards/pattern/secondary-indexes.json' with { type: 'json' };
import patternServerlessSpiky from '../data/cards/pattern/serverless-spiky.json' with { type: 'json' };
import patternServiceDiscovery from '../data/cards/pattern/service-discovery.json' with { type: 'json' };
import patternShortCodeGeneration from '../data/cards/pattern/short-code-generation.json' with { type: 'json' };
import patternStatelessHorizontalScaling from '../data/cards/pattern/stateless-horizontal-scaling.json' with { type: 'json' };
import patternStaticStability from '../data/cards/pattern/static-stability.json' with { type: 'json' };
import patternStreamIngestion from '../data/cards/pattern/stream-ingestion.json' with { type: 'json' };
import patternSyncVsAsyncCalls from '../data/cards/pattern/sync-vs-async-calls.json' with { type: 'json' };
import patternTablePartitioning from '../data/cards/pattern/table-partitioning.json' with { type: 'json' };
import patternTenantIsolation from '../data/cards/pattern/tenant-isolation.json' with { type: 'json' };
import patternTypeaheadSuggestions from '../data/cards/pattern/typeahead-suggestions.json' with { type: 'json' };
import patternTokenBasedSignIn from '../data/cards/pattern/token-based-sign-in.json' with { type: 'json' };
import patternWebhookDelivery from '../data/cards/pattern/webhook-delivery.json' with { type: 'json' };
import patternWebsocketPush from '../data/cards/pattern/websocket-push.json' with { type: 'json' };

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
      componentDns,
      componentLoadBalancer,
      componentNosql,
      componentObjectStorage,
      componentPubsub,
      componentQueue,
      componentRdbms,
      componentRealtime,
      componentSearch,
      componentServerless,
      componentSource,
      componentStream,
      componentStreamProcessor,
      componentWaf,
      componentWorker,
      patternAcidTransactionsIsolation,
      patternAdmissionControl,
      patternApiGatewayEdgeConcerns,
      patternApiStyleChoice,
      patternAsyncNotifications,
      patternAsyncRequestReply,
      patternAvailabilityMath,
      patternBackupAndRestore,
      patternBatchIngestion,
      patternBatchOrStreamChoice,
      patternBloomFilterLookups,
      patternBottleneckFirstScaling,
      patternBulkheadIsolation,
      patternCacheAside,
      patternCacheEvictionAndStampede,
      patternCacheWritePolicies,
      patternCdnCacheKeysAndOriginShield,
      patternCdnCacheableReads,
      patternChangeDataCapture,
      patternChatDeliveryAndPresence,
      patternCircuitBreaker,
      patternClaimCheck,
      patternCompetingConsumers,
      patternConditionalWrites,
      patternConnectionSetupAndProtocols,
      patternDataSharding,
      patternDatabaseModelSelection,
      patternDirectUploadPresignedUrl,
      patternDisasterRecoveryStrategies,
      patternDistributedJobScheduler,
      patternDistributedTracing,
      patternDlqRedrive,
      patternEventDrivenArchitecture,
      patternFeedFanoutStrategies,
      patternGeospatialIndex,
      patternHealthChecksFailover,
      patternHotKeySharding,
      patternIdempotencyKeys,
      patternIdempotencyServerHandling,
      patternL4L7LoadBalancing,
      patternLatencyThroughputFundamentals,
      patternLeaderElectionLocks,
      patternLoadBalancingAlgorithms,
      patternMaterializedView,
      patternMediaStreamingDelivery,
      patternMeteringPipeline,
      patternMicroserviceBoundariesAndData,
      patternMultiAz,
      patternNotificationChannelPipeline,
      patternOutboxSaga,
      patternPerTenantRateLimits,
      patternProvisionedCapacity,
      patternPubsubFanout,
      patternPushVsPullDelivery,
      patternQueueLoadLevelling,
      patternRateLimitingAlgorithms,
      patternReadConsistencyChoice,
      patternReadReplicas,
      patternReservationHoldExpiry,
      patternScheduledPrewarm,
      patternSchedulerWorker,
      patternSearchIndex,
      patternSecondaryIndexes,
      patternServerlessSpiky,
      patternServiceDiscovery,
      patternShortCodeGeneration,
      patternStatelessHorizontalScaling,
      patternStaticStability,
      patternStreamIngestion,
      patternSyncVsAsyncCalls,
      patternTablePartitioning,
      patternTenantIsolation,
      patternTokenBasedSignIn,
      patternTypeaheadSuggestions,
      patternWebhookDelivery,
      patternWebsocketPush,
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
