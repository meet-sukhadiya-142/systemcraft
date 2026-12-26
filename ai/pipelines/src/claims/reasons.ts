// AIA-12 (module 11 §2.10): why a requirement rules a design out, for people. The rules themselves are module 10's; a
// reader knows neither their IDs nor their short names, so each one says what is needed and for what.

const PAYMENTS =
  'taking payments needs an order store that is always up to date, and payment calls that are safe to repeat';
const TENANTS = 'customers who share the system need separated data and a request limit each';
const EMAIL =
  'emails have to be sent in the background, through a queue or topic that keeps failed ones';
const OUTSIDE = 'calls to another company need a timeout, retries and a circuit breaker';

export const REASONS: Readonly<Record<string, string>> = {
  async_notifications: EMAIL,
  batch_ingestion: 'files need a worker or batch job that processes them',
  batch_window: 'the batch has to finish within its time window',
  edge_admission_control: 'every public entry needs a rate limit, a waiting room or a firewall',
  flash_sale_edge:
    'a flash sale needs a rate limit or waiting room at the entry, and stock updates that cannot oversell',
  high_availability: 'high availability needs every part to survive the loss of one zone',
  media_storage: 'media files need object storage',
  no_data_loss:
    'losing no data needs durable queues, workers that are safe to repeat and stores in several zones',
  no_eventual_reads: 'data that must be exact cannot be read from a copy that may be out of date',
  outbound_webhooks:
    'webhooks need a queue that keeps failed deliveries, and a worker that sends them',
  payment_checkout: PAYMENTS,
  payment_integrity: PAYMENTS,
  scheduled_billing: 'subscription renewals need a scheduled worker',
  scheduler_worker: 'scheduled jobs need a schedule and a worker',
  search_index: 'full-text search needs a search index',
  stream_ingestion: 'incoming events need a stream with something that reads it',
  strong_reservation_writes: 'reserving stock needs a store that can refuse an oversold item',
  sync_confirmation_path: 'a user who waits for a confirmation cannot be served through a queue',
  tenant_isolation: TENANTS,
  tenant_isolation_and_limits: TENANTS,
  tenant_rate_limits: TENANTS,
  third_party_guarded: OUTSIDE,
  usage_metering: 'usage-based billing needs events that are collected and counted',
  valid_design: 'the design has errors that have to be fixed first',
  warehouse_load: 'analytics needs a warehouse that something loads',
  workflow_orchestration: 'approvals need a workflow',
  writes_buffered: 'bursts of writes need a queue in front of the database',
};

/** Each reason once, in the order given; a rule nobody has worded yet is named by its ID's words. */
export const reasonsFor = (predicateIds: readonly string[]): string[] => [
  ...new Set(predicateIds.map((id) => REASONS[id] ?? id.replaceAll('_', ' '))),
];
