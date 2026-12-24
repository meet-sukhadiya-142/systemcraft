import type { ArchitectureDoc, RequirementSpec, TraitId, Workload } from '@systemcraft/domain';

// deriveTraits (A§10.4.2): traits that code can establish from the requirement, the workload and the design. The model
// never invents a constraint: these suggest rules and patterns, and the user confirms the requirement's trait list.

/** Team thresholds for workload traits (code constants; a change bumps the knowledge version). */
export const TRAIT_THRESHOLDS = {
  /** Read share at or above which a workload is read-heavy (the SCL-01 threshold). */
  readHeavyShare: 0.7,
  /** Read share at or below which a workload is write-heavy. */
  writeHeavyShare: 0.3,
  /** Peak multiplier at or above which traffic is bursty (the SCL-02 burst). */
  burstMultiplier: 3,
  /** Peak multiplier below which traffic is steady. */
  steadyMultiplier: 1.5,
  /** Low-baseline, spiky traffic (TR-17): below this many RPS with a peak of at least `spikyMultiplier`. */
  lowBaselineRps: 50,
  spikyMultiplier: 5,
  /** Payloads above the catalog queue payload limit (`maxPayloadKB`, 256 KB) need a claim check. */
  largePayloadKB: 256,
  /** A declared hot-key share at or above this is a hot-key workload. */
  hotKeyShare: 0.1,
  /** A top tenant at or above this share of traffic is a noisy neighbour. */
  noisyTenantShare: 0.1,
} as const;

/** Traits each capability implies once confirmed (module 10 knowledge artefacts). */
export const CAPABILITY_TRAITS: Readonly<Record<string, readonly TraitId[]>> = {
  'payments.checkout': ['payments', 'idempotency_required'],
  'notifications.email': ['notifications'],
  'jobs.scheduled': ['scheduled_jobs'],
  'integration.third_party': ['third_party_dependency'],
  'integration.webhooks': ['third_party_dependency'],
  'ingest.stream': ['streaming_ingestion'],
  'ingest.batch': ['batch_ingestion'],
  'storage.warehouse': [],
  'durability.no_data_loss': ['no_data_loss'],
  'tenancy.isolation': ['multi_tenant'],
  'tenancy.rate_limiting': ['multi_tenant'],
  'billing.usage_metering': ['usage_billing'],
  'billing.subscriptions': ['subscriptions'],
  'availability.high': ['high_availability'],
  'search.full_text': ['search'],
  'media.storage': ['media_uploads'],
  'workflow.approvals': ['admin_approvals'],
  'inventory.reservation': ['inventory_contention'],
  'edge.admission_control': [],
};

const T = TRAIT_THRESHOLDS;

export function deriveTraits(
  spec: RequirementSpec,
  doc: ArchitectureDoc,
  workload: Workload,
): TraitId[] {
  const traits = new Set<TraitId>();
  if (spec.domain === 'flash_sale') traits.add('flash_sale');
  for (const c of spec.capabilities) for (const t of CAPABILITY_TRAITS[c.id] ?? []) traits.add(t);

  if (workload.readShare >= T.readHeavyShare) traits.add('read_heavy');
  if (workload.readShare <= T.writeHeavyShare) traits.add('write_heavy');
  const multiplier = workload.peak?.multiplier ?? 1;
  if (multiplier >= T.burstMultiplier) traits.add('bursty_traffic');
  if (multiplier < T.steadyMultiplier) traits.add('steady_traffic');
  if (workload.rps < T.lowBaselineRps && multiplier >= T.spikyMultiplier) {
    traits.add('low_baseline_spiky');
  }
  if (workload.batch) {
    traits.add('batch_ingestion');
    traits.add('completion_window');
  }
  if (workload.tenants) {
    traits.add('multi_tenant');
    if (workload.tenants.topTenantShare >= T.noisyTenantShare) traits.add('noisy_neighbor');
  }
  if (workload.payloadKB > T.largePayloadKB) traits.add('large_payloads');

  for (const node of doc.nodes) {
    const share = node.config['hotKeyShare'];
    if (typeof share === 'number' && share >= T.hotKeyShare) traits.add('hot_keys');
  }
  return [...traits].sort();
}
