import type { PredicateOutcome } from '@systemcraft/domain';
import { APIGW_TO_ALB, apigwToAlb } from './apigw-to-alb.js';
import type { PredicateContext } from './context.js';
import * as r from './requirements.js';

// The predicate registry: every `predicateId` named by a capability or trait rule resolves here (the knowledge CI
// check fails on any that does not). G4, scenario eligibility, the sizer, the enumerator and the preview worker all
// reach these through evaluatePredicate().

export type Predicate = (ctx: PredicateContext) => PredicateOutcome;

export const PREDICATES: Readonly<Record<string, Predicate>> = {
  // capabilities
  payment_checkout: r.paymentCheckout,
  async_notifications: r.asyncNotifications,
  scheduler_worker: r.schedulerWorker,
  third_party_guarded: r.thirdPartyGuarded,
  stream_ingestion: r.streamIngestion,
  batch_ingestion: r.batchIngestion,
  warehouse_load: r.warehouseLoad,
  no_data_loss: r.noDataLoss,
  tenant_isolation: r.tenantIsolation,
  tenant_rate_limits: r.tenantRateLimits,
  usage_metering: r.usageMetering,
  high_availability: r.highAvailability,
  search_index: r.searchIndex,
  media_storage: r.mediaStorage,
  workflow_orchestration: r.workflowOrchestration,
  strong_reservation_writes: r.strongReservationWrites,
  edge_admission_control: r.edgeAdmissionControl,
  scheduled_billing: r.scheduledBilling,
  outbound_webhooks: r.outboundWebhooks,
  // trait rules
  writes_buffered: r.writesBuffered,
  flash_sale_edge: r.flashSaleEdge,
  flash_sale_readiness: r.flashSaleReadiness,
  payment_integrity: r.paymentIntegrity,
  third_party_async: r.thirdPartyAsync,
  batch_window: r.batchWindow,
  tenant_isolation_and_limits: r.tenantIsolationAndLimits,
  noisy_neighbor_controls: r.noisyNeighborControls,
  reads_offloaded: r.readsOffloaded,
  no_eventual_reads: r.noEventualReads,
  serverless_considered: r.serverlessConsidered,
  sync_confirmation_path: r.syncConfirmationPath,
  claim_check: r.claimCheck,
  hot_keys_mitigated: r.hotKeysMitigated,
  // module 12's ingress rewrite eligibility (ARCHITECTURE §5.13), used by COST-08
  [APIGW_TO_ALB]: ({ g, policy }) => apigwToAlb(g, policy),
};

export const PREDICATE_IDS: readonly string[] = Object.keys(PREDICATES).sort();
