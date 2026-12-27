# Component taxonomy and implementation levels

> The palette, the engine and the AI all work from one catalog. This file lists every component category SystemCraft knows about. For each one it gives the capability levels, purpose, configuration, engine behaviour, connectivity, capacity, cost basis, latency and MVP status. It expands A§5 of [ARCHITECTURE.md](../ARCHITECTURE.md) without changing it.
>
> Owners: [02 Component catalog and pricing](./modules/02-component-catalog-and-pricing.md) (P0 and P0-lite component data, registry verification, edge rules), [03 Calculation engine](./modules/03-calculation-engine.md) (engine archetypes) and [04 Canvas editor and projects](./modules/04-canvas-editor-and-projects.md) (the palette and configuration forms read this data). Family cards belong to [10 Knowledge and policy checks](./modules/10-knowledge-and-policy-checks.md). Nothing here is implemented yet.

## 1. How to read this file

| Term | Meaning |
|---|---|
| **CL0–CL3** | Capability level (A§5.1): **CL0** basic (simplest, no HA); **CL1** standard (production-grade in one region: multi-AZ, autoscaling, health checks); **CL2** advanced (L7 routing, sharding, replicas, FIFO, streams, edge logic); **CL3** global or enterprise (multi-region, cell-based, dedicated isolation). A level is a configuration of a variant, not a separate component |
| **P0** | Full fidelity, in the palette, in the demo or a hard threshold. The 13 palette items of A§5.8 (8 of them required by the brief). Data in module 02 and cards in module 10, Stages 1–3 |
| **P0-lite** | 2–4 config fields and 1–3 price entries, so the sample systems load and compute. The 11 items of A§5.9. Data in module 02 and cards in module 10, in Stage 3 [GD-13] |
| **P1** | Built in Stages 4–5 only if every P0 item is green. Cut first ([RISKS-AND-DELIVERY.md](./RISKS-AND-DELIVERY.md) §3) |
| **P2** | Catalog data or documentation only: not selectable in the palette at the MVP (unsupported variants are never selectable, A§14.5) |
| **Role** | Connectivity class used by the edge rules (§3) |
| **Archetype** | The engine capacity model (A§5.7). A new component maps to an existing archetype, so it is data, not engine code |
| **Cost basis** | The billing units the pricing snapshot prices. **No price appears in this file**: rates come only from the pinned snapshot with their official URL (G7, T-04). A meter with a row in the organisers' base price chart is priced from that row ("chart `id`" below); every other meter comes from the AWS reference and appears in the reference price chart (A§5.15) |
| **Chart tiers** | Where the chart lists sizes, its IDs are the tiers (`compute.medium`, `sql.small`, `cache.medium`, `lb.medium`, `vm.m7g.large`, …). Their capacity and unloaded latency are the chart's assumptions (`organiser_assumption`), read as per instance and including the hop [A]. For server pools L_f = chart latency − S₀, fixed per tier and never negative; hop latency defaults to 0 (A§5.15) |
| **Ranges** | Validation guards (`E_CONFIG_RANGE`). Values marked [A] come from ARCHITECTURE.md; the others are [GD] input guards, not AWS limits. Provider limits live in the capacity registry with sources (T-05) |
| **Latency** | L_f = fixed non-queueing latency (A§5.12). "M/M/c" means the node also adds service time and queueing (`latency.erlangC`); "delay" means L_f only |

## 2. Categories

### 2.1 Traffic sources

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| Client / traffic source | `client.web` (D-47 merged `client.mobile` and `client.partner`) | One client type emitting the workload | Several segments with shares | Tenant-segmented traffic | Geo-distributed shares | Seeds the live request workload | **P0** · 02 Catalog · Stage 1 |
| Batch / file producer | `source.batch` | S3 file drops | Stream producers (devices, CDC) | — | Cross-region feeds | Seeds nightly batch volume (records, files, window) | **P0** preset (S2); advanced controls P1 · 02 Catalog · Stage 2 |
| Scheduler | `scheduler.eventbridge` | Cron or rate schedule | — | — | — | Emits fixed-rate triggers (jobs, billing runs) | **P0-lite** · 02 Catalog · Stage 3 |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| Client | entry · `source` | share 1.0 (0–1; normalised over request clients); clientRttMs unset (≥ 0, P1 display) | Emits reads = R·share·r and writes = R·share·(1 − r) (`seed.client`) | — | None (traffic origin) | Client round trip only if configured |
| Batch producer | entry · `source.batch` | Uses `workload.batch` (records, windowSec, runsPerMonth, recordsPerFile ≥ 1) | Emits records or file units per run; never takes a share of live RPS | — | None of its own | — |
| Scheduler | entry · `source.schedule` | invocationsPerMinute (> 0) | Emits a fixed async trigger rate | — | Invocations per million | Async only (never on a user path) |

### 2.2 Networking and traffic management

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| DNS and traffic management | `dns.route53` | Simple routing | Health-checked failover | Weighted, latency or geo routing | Global Accelerator (anycast) | Resolve names; global or coarse distribution | P1 · 02 Catalog |
| CDN | `cdn.cloudfront` | Static caching | Full-site caching with TTLs | Edge functions, origin shield | Multi-CDN | Serve cacheable reads at the edge; cut origin load and egress | **P0** · 02 Catalog · Stages 1–2 |
| **API gateway** | `apiGateway.rest`, `.http` (D-47: WebSocket is `realtime.websocket`, in the Compute group) | HTTP API (routing, JWT auth, throttling) | REST API (usage plans, API keys, validation, response cache) | WebSocket API; GraphQL (AppSync); self-managed gateway | Multi-region with latency routing | Managed L7 entry with auth, throttling and quotas | **P0** · 02 Catalog · Stage 1 (websocket variant: P1) |
| **Load balancer** | `loadBalancer.alb`, `.nlb` (D-47: DNS is `dns.route53`, global traffic `dns.globalAccelerator`) | DNS round-robin | **L4 NLB** (TCP/UDP/TLS, static IPs, very low latency) | **L7 ALB** (host, path and header routing, gRPC, WebSocket, OIDC, WAF) | Global (Route 53 + Global Accelerator) | Spread traffic across targets; L4 vs L7 trade-offs (A§5.3) | **P0** for `.alb`, `.nlb` and `.dns` (A§5.8) · 02 Catalog · Stage 1; `.global` P2 (A§5.3) |
| Rate limiter / waiting room (removed by D-47) | — | Per-route throttling | Per-tenant or per-key token bucket | Priority load shedding | Virtual waiting room | Admit only what the system can serve; queue or shed the excess | **P0-lite** · 02 Catalog · Stage 3 |
| Internal (east-west) traffic | `loadBalancer.alb` (internal scheme), service mesh | Service DNS | Internal ALB | Service mesh; VPC Lattice | Cross-region mesh | Service-to-service routing | P2 (internal ALB via `scheme`: P1) |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| DNS | ingress · `router.dns` | routingPolicy (simple) | Resolution happens before the request; no request-path load | Elastic | Hosted zones; queries | ≈ 0 on the request path |
| CDN | edge · `cache.edge` | cacheableFraction 0.6 (0–1) [A]; edgeHitRatio 0.9 (0–1) [A] | Origin reads = reads × (1 − q·hₑ) (`cdn.origin`); writes pass through | Elastic, no modelled ceiling (stated explicitly) | Requests; data transfer out to the internet | 1 ms on an edge hit (delay) |
| API gateway | ingress · `router.quota` | throttleRps (account quota; ≥ 0); usagePlans, apiKeys, authoriser, requestValidation (off); cacheGB (off) | Pass-through by class; feature flags feed swap eligibility and COST-05/08 | **Shared account-and-region quota** (10,000 RPS steady, adjustable, A§5.11): utilisation = admitted RPS ÷ quota. A quota breach is a throughput failure, not latency (ADR-12) | HTTP: chart `apigw` rows, requests per million (tiered at 300 million, aggregated per account before walking); REST requests and cache GB-hours from the AWS reference | HTTP 5 ms (chart), REST 6 ms (delay) |
| Load balancer | ingress · `router.elastic` | ALB tier `lb.small` (or `lb.medium`, `lb.large`); requestsPerConnection 20 (≥ 1); ruleCount 10 (≥ 0); scheme internetFacing; publicIPv4Count (≥ 0); `.dns`: queriesPerMonth unset (≥ 0) | Pass-through; spreads by weight to targets | ALB chart tier: 1,000, 5,000 or 20,000 RPS, a provisioned limit (`cap.lbTier`: utilisation and health, no queueing). NLB and an untiered ALB: Elastic, no fixed RPS ceiling (reserved LCUs are a minimum) | ALB: chart `lb.<tier>` per load balancer-month, its LCUs included; untiered ALB: hours + LCU-hours (new and active connections, GB processed, rule evaluations); NLB: hours + NLCU-hours (AWS reference); public IPv4 address-hours (AWS reference). **DNS (`.dns`):** chart `dns.zone` months; queries are priced only when `queriesPerMonth` is set, otherwise a listed `costExclusions` entry ("DNS queries not costed") shown in the cost panel, never a silent zero | ALB 1 ms, NLB 0.3 ms (delay); DNS ≈ 0 on the request path |
| Rate limiter / waiting room | ingress · `limiter` | limitRps (required, > 0); excessMode shed or wait | Admits min(offered, limit). The excess is shed (rejected and reported as unserved, never as capacity, ADR-18) or waits (queue semantics) | The configured limit | None of its own: implemented by gateway throttling or WAF rate rules, counted there (stated in the cost panel) | Delay; waiting time in wait mode |
| Internal traffic | ingress · `router.elastic` | As the load balancer | As the load balancer | Elastic | As the load balancer | As the load balancer |

**L4 vs L7 (A§5.3).** Choosing an NLB changes the base latency (0.3 ms instead of 1 ms), the billing unit (NLCU-hours from the AWS reference instead of a chart `lb.*` tier) and the feature set: no host or path routing, WAF or OIDC. The swap ALB → NLB is blocked when any of those is required. API Gateway → ALB (`apigw_to_alb`) is blocked when usage plans, API keys, authorisers, request validation, gateway caching or per-client throttling are required (A§5.13).

### 2.3 Edge security and identity

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| WAF / DDoS protection | `waf.webAcl` | Shield Standard (included) | Web ACL with managed rules | Rate-based rules, bot control | Shield Advanced | Filter malicious traffic; rate rules at the edge (SEC-01, TR-02) | **P0-lite** · 02 Catalog · Stage 3 |
| Identity provider (authentication) | `identity.cognito` | User pool | JWT validated at the gateway | Tenant-aware claims | — | Sign-in and tokens; the gateway validates JWTs | **P0-lite** · 02 Catalog · Stage 3 |
| Authorisation | Gateway authoriser (`apiGateway.*` feature flag), app-level policies | JWT authoriser | Lambda authoriser | Tenant-scoped claims and row-level security (`tenantKey` policy) | — | Who may call what | P0 as flags and policies (no separate node) |
| Secrets, keys and encryption | `security.secretsManager`, `security.kms` | Encryption at rest (default) | Secrets Manager rotation | Customer-managed KMS keys | Multi-region keys | Protect credentials and data | P2 (`cost.only`); encryption is a data policy flag (A§5.10) |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| WAF | edge · `filter` | ruleCount 10 (≥ 0); blockShare 0 (0–1) | Passes (1 − blockShare) of requests downstream | Elastic | Web ACL and rules per month; requests per million | 1 ms (delay) |
| Identity provider | sink · `sink.external` | monthlyActiveUsers (≥ 0); authCallShare 0.01 (0–1) | Terminal for authentication calls (share of client traffic) | Provider quota (user input or registry entry with source) | Monthly active users, tiered | User input (delay) |
| Authorisation | Policy on gateway or compute nodes | `authoriser` flag; tenant policies | No extra traffic at P0 (a Lambda authoriser call is a P1 refinement) | — | Included in the gateway or compute line | Included in the hop |
| Secrets, keys | — · `cost.only` | Requests per month (≥ 0) | No request-path traffic | — | Per secret per month; API calls | — |

**Security checks without new nodes.** SEC-01 (public entry without a WAF or limiter), SEC-02 (client → datastore edge, also rejected by edge rule V3) and J6 (authentication, secrets and encryption basics) work on these flags and policies.

### 2.4 Compute

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| **VM cluster** | `compute.ec2` | Single EC2 instance | Auto Scaling group across AZs | Mixed instances, Graviton, Spot for workers | Multi-region | Stateless application tier on instances | **P0** · 02 Catalog · Stage 1 |
| **Containers** | `compute.fargate`, `compute.eks` | Single task | ECS Fargate service with autoscaling | EKS with HPA or Karpenter | Multi-cluster | Stateless application tier on containers | **P0** · 02 Catalog · Stage 1 (EKS shares the archetype; its tier data is added with the others in Stage 2) |
| **Serverless function** | `serverless.lambda` | On demand | Reserved concurrency | Provisioned concurrency, SnapStart, Graviton | Multi-region | Event- or request-driven code without servers | **P0** · 02 Catalog · Stage 2 |
| Worker / consumer | `worker.fargate`, `worker.lambda` | Single consumer | Competing consumers scaled on queue depth | Partition-aware consumer group | — | Drain queues and streams | **P0** · 02 Catalog · Stage 2 |
| Workflow orchestrator | `workflow.stepFunctions` | Lambda chain | Step Functions Express | Step Functions Standard (sagas, human approval) | — | Multi-step processes, compensation | **P0-lite** · 02 Catalog · Stage 3 |
| Batch ETL | `batch.glue` | Scheduled container task | Glue job (DPU) | Spark on EMR Serverless | — | Nightly transformations within a window | **P0-lite** · 02 Catalog · Stage 3 |
| Stream processor | `streamProcessor.flink` [GD ID] | Lambda on a stream | Managed Flink | Stateful exactly-once Flink | — | Continuous stream transforms | P2 |
| Autoscaling | Policy on compute nodes | Fixed replicas | Target tracking `{min, max, target}` | Scheduled pre-warm, warm throughput | — | Follow load; size peaks | **P0** as a policy (A§5.10) |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| VM cluster, containers | compute · `pool.instances` | tier `compute.medium` (Fargate: `compute.small`, `.medium`, `.large`) or `vm.*` (EC2, default `vm.m7g.large`; Arm for m7g, c7g, r7g and t4g); replicas 2 (1–1,000 [A]); autoscaling min 2, max 10, target 0.6 (min ≤ max; target 0.1–0.95); cpuMsPerRequest 4, the chart profile (> 0; light 2 and heavy 20 [A] as overrides); ioOverheadMs 0 (≥ 0); arch x86_64 for Fargate | Pass-through by class to its outgoing edges with `callsPerRequest` and retries (`route.attempts`) | `cap.pool` CPU = replicas × vCPU × 1,000 ÷ cpuMs: 250, 500 or 1,000 RPS per chart task. Burstable `vm.t3.*` and `vm.t4g.*` add a `cpuBaseline` dimension (× baseline share) that sets health and ceilings but never the service time; network | EC2: chart `vm.<type>` instance-months; Fargate: chart `compute.<tier>` task-months; **EKS: two meters, chart `k8s.cluster` plus the node group's instances**; `autoscaled` = Σ replicas × interval hours ÷ 730, + 900 s padding per peak [A] | 16 ms + ioOverheadMs + 4 ms service + wait (M/M/c per replica, c = vCPUs; 20 ms unloaded, chart) |
| Lambda | compute · `pool.concurrency` | memoryMB 512, the chart's `function` row (128–10,240 [A]); durationMs 28 ms at the chart default, otherwise derived from cpuMs and the memory's vCPU share, or set (> 0, within the catalog's function limit); reservedConcurrency none; provisionedConcurrency 0 (≥ 0); coldStartRate 0.01 (0–1); arch x86_64 | Pass-through by class | `cap.lambda`: N = invocations/s × duration, checked against reserved, remaining and account concurrency (default 1,000, verify per account [A]); synchronous rate ≤ 10 × concurrency | Chart `function` per million requests at 512 MB and ≤ 100 ms billed; otherwise requests + GB-seconds (AWS reference); provisioned concurrency GB-seconds (AWS reference); `per-request` | 2 ms invoke overhead + coldStartRate × cold-start time + duration (M/M/c on concurrency; 30 ms unloaded at the chart default) |
| Worker | compute · `pool.instances` or `pool.concurrency` | As compute or Lambda, plus batchSize 10 (1–10), consumersPerReplica 1 (≥ 1), visibilityTimeoutSec 30 (> 0), maxConcurrency, optional enforced `drainCapMps` (A§8.6) | Consumes from a buffer at drain rate μ; downstream sees at most μ (`queue.balance`) | Drain capacity from replicas or concurrency; `queue.drainHint` suggests a starting size and is never credited as capacity | As compute or Lambda, including recovery work after peaks | Off the user path: contributes to completion time vs the async target |
| Workflow | orchestrator · `router.quota` + per-transition cost | type standard or express; transitionsPerExecution 5 (≥ 1) | Starts tasks; async by default, sync when invoked synchronously | Execution quota (registry, sourced) | Standard: chart `workflow`, per 1,000 steps; Express: requests + GB-seconds (AWS reference) | Delay; on the user path only if invoked synchronously |
| Batch ETL | batch · `batch.window` | dpus 10 (≥ 1); recordsPerDpuSec (benchmark assumption, labelled); runsPerMonth 30 | Processes each run's records or files within the window; writes to stores | Workers × throughput vs window: the window check (TR-10) | Chart `etl` DPU-hours per run | Completion time vs window |

### 2.5 Caching (basic vs advanced, A§5.4)

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| **In-memory distributed cache** | `cache.redis`, `cache.redisServerless` | Single Redis or Valkey node | Primary + replica, Multi-AZ failover | Cluster mode (shards × replicas); ElastiCache Serverless | Global Datastore | Absorb reads before the store; session and hot data | **P0** · 02 Catalog · Stage 1 |
| CDN cache | `cdn.cloudfront` (§2.2) | Static | Full site with TTLs | Edge functions, origin shield | Multi-CDN | Edge reads | **P0** |
| Gateway response cache | `apiGateway.rest` with `cacheGB` | — | REST API cache | — | — | Cache GET responses at the gateway | Flag at **P0** (blocks `apigw_to_alb` when required); hit-ratio effect P1 |
| In-process cache (L1) | `cache.local` | Per-instance LRU, no network hop | — | — | — | Hot items inside app instances (TR-20) | P1 |
| Store accelerator | `cache.dax` [GD ID] | — | DAX for DynamoDB | — | — | Read cache in front of DynamoDB | P2 |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| Distributed cache | cache · `cache.distributed` | nodeType = tier `cache.small` (or `.medium`, `.large`); shards 1 (≥ 1); replicasPerShard 1 (≥ 0); **hitRatio** from the workload, else 0.75 (0–1 [A]); writePolicy invalidate (or write-through, write-behind); coalesceFactor 1.0 (0 < f ≤ 1; write-behind only) [GD]; readFromReplica off; workingSetGB (≥ 0) | Reads in → misses out: reads × (1 − h) to the backing store (`cache.backing`); layered caches multiply Π(1 − hᵢ). Writes by policy: **invalidate** needs a separate write path to the store when the cache or its store receives writes (a read-only lookup cache such as B.5's `refcache` needs none and counts zero invalidations); **write-through** forwards synchronously over a sync cache → store edge; **write-behind** forwards writes × `coalesceFactor` over an **async** cache → store edge (V7, `E_CACHE_WRITE_ROUTE`; §3.2 rule 37) | `cache.ops` (lookups + fills + writes) vs shards × operations per node (chart: 10,000, 30,000 or 60,000 per node, organiser assumption); replicas add read capacity only with readFromReplica; working set > 80% of memory → warning "configured hit ratio is unlikely"; hotKeyShare raises one shard | Chart `cache.<tier>` node-months (`fixed`; replicas count); Serverless: GB-hours stored + processing units (AWS reference, `per-request`) | (1 ms − S) + service time S + wait (M/M/c, one server per shard; 1 ms unloaded, chart) |
| L1 cache | cache · `cache.local` | hitRatio (0–1) | As above, no network hop | In-process | None of its own | ≈ 0 |

**Advanced caching behaviours** (A§5.4): read-through and refresh-ahead behave like cache-aside for load; the cold-cache failure test caps the hit ratio at 0.2; hot keys use key sharding or an L1 (TR-20, SCL-04).

### 2.6 Data storage

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| **Relational database** | `rdbms.postgres`, `.mysql`, `.aurora` | RDS single-AZ | Multi-AZ (standby) | Read replicas; Multi-AZ DB cluster; Aurora (provisioned or Serverless v2) | Sharded or distributed SQL; Aurora Global | Transactional system of record | **P0** · 02 Catalog · Stage 1 |
| Connection pooler | `proxy.rdsProxy` [GD ID] | PgBouncer sidecar | RDS Proxy | — | — | Multiplex connections (SCL-03, SCL-08) | P1 |
| **NoSQL key-value / wide-column** | `nosql.dynamodb` | On-demand | Provisioned with autoscaling | GSIs, transactions, DAX, write-sharded hot keys | Global tables (multi-active) | Key-value system of record at any scale | **P0** · 02 Catalog · Stage 2 |
| Document database | `docdb.documentdb` [GD ID] | Single instance | Replica set | Elastic clusters | Global clusters | JSON documents | P2 |
| Search | `search.opensearch` | Single node | 3 nodes Multi-AZ, dedicated managers | Warm and cold tiers; serverless | Cross-cluster replication | Full-text and faceted search | **P0-lite** · 02 Catalog · Stage 3 |
| Object storage | `objectStorage.s3` | S3 Standard | Lifecycle tiers | Prefix partitioning; S3 Express One Zone | Cross-region replication | Files, media, data lake | **P0** · 02 Catalog · Stage 2 |
| Data warehouse | `warehouse.redshiftServerless` | Redshift Serverless | Provisioned RA3 | Concurrency scaling | Cross-region data sharing | Analytics loads within a window | **P0-lite** · 02 Catalog · Stage 3 |
| File storage | `fileStorage.efs` [GD ID] | One Zone | Regional (multi-AZ) | Elastic or provisioned throughput | Cross-region replication | Shared POSIX file system | **P2, proposed addition — not in A§5.2**; catalog data only |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| Relational | store · `store.primaryReplica` | instanceClass = tier `sql.small` (or `.medium`, `.large`); deployment multiAzInstance (or singleAz, multiAzCluster); readReplicas 0 (0–15, verify per engine in Stage 2); readRouting replicas when > 0; storageGB 100 (> 0); queryProfile simple OLTP; poolSizePerClient 10 (≥ 1); proxy off | Terminal for reads and writes; outward edges only async (notifications, CDC) | `cap.primary`: chart tiers μw = μr = 500, 1,500 or 3,000 operations/s per instance (organiser assumption; `sql.replica` as `sql.medium`); other variants μw = vCPU × 150, μr = vCPU × 500 (benchmark [A]); primary ρ = λw/μw + λr/μr; replica ρ = (λr ÷ n)/μr + 0.25·λw/μw; connections vs `max_connections` = LEAST(DBInstanceClassMemory ÷ 9,531,392, 5,000) [A]; deployment patterns per A§5.6 (writes never scale with replicas). **Capacity uses the deployment's physical and readable instance counts** (`DeploymentDef`: a Multi-AZ instance has 2 physical instances and 1 readable one) | **Billing uses the deployment's `billingFactor` on the chart lines, never the physical count:** chart `sql.<tier>` and `sql.storage` × 1 single-AZ, × 2 Multi-AZ instance, instance × 3 Multi-AZ cluster [A] (A§5.15). Plus one chart `sql.replica` per read replica; Aurora instances + storage and Serverless v2 ACU-hours (`autoscaled`) from the AWS reference | Chart tiers: (5 ms − S) + S + wait, S = 1,000 × vCPU ÷ chart rate (4 ms on `sql.small`), M/M/c per instance, servers = vCPUs; +1 ms on writes with a synchronous standby. Other variants: 1 ms + read 2 ms or write 6.67 ms service |
| DynamoDB | store · `store.requestUnits` | capacityMode onDemand (or provisioned); rcu and wcu (provisioned only, ≥ 1); readConsistency eventual (or strong); transactionalShare 0 (0–1); gsiCount 0 (≥ 0); itemSizeKB = payload (≤ 400 [A]); hotKeyShare 0 (0–1); storageGB 10 | Terminal; streams outward only async (CDC) | `cap.ddb`: WRU = ⌈KB⌉ (× 2 transactional); RRU = ⌈KB ÷ 4⌉ × (0.5 eventual, 1 strong, 2 transactional); per-partition 3,000 RCU and 1,000 WCU; hot partition = share × units/s; table quota 40,000 units (verify) [A] | On-demand: chart `nosql.read` and `nosql.write` per million request units (`per-request`); provisioned: RCU- and WCU-hours from the AWS reference (`fixed` or `autoscaled`); chart `nosql.storage` GB-month | Reads and writes 5 ms (chart; delay; not an AWS guarantee) |
| Search | store · `pool.instances` | instanceType; nodes 3 (≥ 1); cpuMsPerQuery 10 (> 0) | Terminal for queries | `cap.pool` with cpuMsPerQuery | Chart `search` instance-months + storage GB-month (AWS reference) | 1 ms + service time (M/M/c) |
| Object storage | store · `store.requestQuota` | storageGB 100 (≥ 0); storageClass Standard; prefixes 1 (≥ 1) | Terminal for PUT and GET; event notifications outward only async | `cap.s3` = prefixes × 3,500 writes and 5,500 reads per second (planning baseline, not a hard quota [A]) | Chart `objectstore` storage GB-month; PUT-class and GET-class requests (AWS reference); egress via data transfer (§2.11) | 100 ms small-object GET or PUT (verify) |
| Warehouse | store · `batch.window` | baseRpu 8 (≥ 1); loadRecordsPerRpuSec (benchmark assumption, labelled) | Loads each run's records within the window | RPUs × throughput vs window | Chart `warehouse` RPU-hours | Completion time vs window |

**Database deployment patterns** (where reads and writes go, failover, engine and cost effect) are the A§5.6 table: single-AZ; Multi-AZ instance (standby not readable); Multi-AZ DB cluster (2 readable standbys); read replicas (async, writes do not scale, 0.25 replay cost); Aurora; Aurora Serverless v2; sharded SQL; global (P2); DynamoDB on-demand vs provisioned. The scaling dialog uses exactly these patterns for vertical, horizontal and hybrid options (A§9.2).

### 2.7 Messaging and streaming (sync vs async, A§5.5)

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| **Message queue** | `queue.sqs`, `queue.sqsFifo` | SQS Standard | DLQ, redrive, long polling, batching | SQS FIFO; high-throughput FIFO | — | Point-to-point async buffer; load levelling (TR-01) | **P0** · 02 Catalog · Stage 2 |
| Dead-letter queue | `queue.sqs` with `role=deadLetter`, or the `dlq` flag on a queue | — | DLQ with `maxReceives` | Redrive | — | Keep poison messages for redrive (REL-02, TR-07, TR-09) | **P0** (flag and node) |
| **Event stream** | `stream.kinesis`, `stream.msk` | Kinesis on-demand | Kinesis provisioned shards | MSK provisioned (brokers, partitions) | MSK Serverless; multi-region replication | Ordered, replayable log with retention | **P0** · 02 Catalog · Stage 2 |
| Pub/sub and event bus | `pubsub.sns`, `pubsub.eventbridge` | SNS standard; EventBridge default bus | SNS → SQS fan-out; custom buses and rules | Message filtering; Pipes; archive and replay | Global endpoints | Fan out one event to many consumers | **P0-lite** · 02 Catalog · Stage 3 |
| Stream delivery (removed by D-47) | — | Firehose → S3 | Transformation, Parquet conversion | → Redshift or OpenSearch; dynamic partitioning | — | Buffered delivery into a lake | **P0-lite** · 02 Catalog · Stage 3 |
| Message broker | `mq.amazonMq` [GD ID] | Single instance | Active/standby | — | — | Protocol compatibility (AMQP, JMS) | P2 |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| Queue (and DLQ) | buffer · `buffer.queue` | batchSize 10 (1–10 [A]); retentionSec 345,600 (≤ 1,209,600 [A]); dlq on; maxReceives 5 (≥ 1); messageGroups (FIFO, ≥ 1) | Async in; consumers drain at μ; `queue.balance` Q′ = max(0, Q + (m − μ)Δ); reports backlog, maximum age (backlog ÷ μ), drain time and recovery; **unbounded** when μ ≤ inflow with no recovery; a DLQ receives the failed share | Standard: no fixed API rate modelled, ≈ 120,000 in flight [A]; FIFO: 300 calls/s per partition per action (3,000 messages/s in batches of 10) [A] | Requests per million in 64 KB chunks (chart `queue` and `dlq`; SQS FIFO from the AWS reference); batching reduces requests [A] | 10 ms enqueue (async hop: the user path stops at the acknowledgement) |
| Stream | buffer · `buffer.stream` | Kinesis: capacity mode, shards; MSK: brokers, partitions; retention (must exceed the worst drain time, TR-09) | As the queue, ordered per shard or partition; consumer parallelism ≤ shard count | Kinesis per shard: 1 MB/s and 1,000 records/s in, 2 MB/s and 2,000 records/s out [A]; MSK: the chart's 1,000, 10,000 or 20,000 messages/s per `broker.*` tier (organiser assumption), with the per-partition planning value (benchmark, verify) [A] | Kinesis provisioned: chart `stream` shard-months + PUT payload units (AWS reference); Kinesis on-demand: stream-hours + data in and out (AWS reference; confirm the units when the snapshot is built); MSK: chart `broker.<tier>` broker-months + storage (AWS reference) | 10 ms Kinesis put, 5 ms MSK produce (async hop) |
| Pub/sub, event bus | fanout · `router.fanout` | subscriptions 1 (≥ 1); filterFraction 1.0 (0–1) | Outbound = inbound × subscriptions × filterFraction | Elastic (quota in the registry) | SNS publishes (chart `pubsub`) or EventBridge events (AWS reference) per million, plus deliveries | 10 ms (async hop) |
| Stream delivery | buffer · `buffer.stream` (delivery) | bufferSizeMB 5 (> 0); bufferIntervalSec 60 (> 0) | Buffers records and flushes to the destination store (the only buffer → store edge, §3) | Registry quota | GB ingested, rounded up to 5 KB per record [A] | Async; completion includes the buffer interval |

**Async rule** (A§5.5). An async edge ends the user-facing latency path at the dispatch acknowledgement. The work behind it is reported as **completion time** against the async target (default 300 s, "Assumed"). A dashed edge alone creates no buffering, throughput or durability: only a buffer node does.

### 2.8 Integration and external services

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status · module · stage |
|---|---|---|---|---|---|---|---|
| External / third-party API (removed by D-47) | — | REST dependency with base latency and rate limit | Timeouts, retries, circuit breaker | Async via a queue; response cache | Multi-provider failover | Payments, partner APIs, webhooks | **P0** · 02 Catalog · Stage 2 |
| Email (removed by D-47) | — | SES | SES behind a queue | — | — | Transactional email | **P0-lite** · 02 Catalog · Stage 3 |

| Component | Role · archetype | Key config: default (range) | Input → output | Capacity | Cost basis | Latency |
|---|---|---|---|---|---|---|
| External API | sink · `sink.external` | baseLatencyMs 150 (≥ 0); **rateLimitRps** (required, > 0); timeoutMs 1,000 (> 0); retries; circuitBreaker; verified public price ID **or** explicit exclusion | Terminal; utilisation = calls ÷ rateLimitRps; retries multiply attempts (`route.attempts`) | Provider contract: a user input, a G0-resolved `rateLimitRps` or a pattern's required input; the seeds carry Appendix B's synthetic fixture assumptions on each sink ([GD-25], [Knowledge: knowledge artefacts](./modules/10-knowledge-and-policy-checks.md#knowledge-artefacts)) | A verified public price, or an explicit exclusion from cost scope; the samples exclude third-party fees (A§8.9, Appendix B) | User input, default 150 ms (delay) |
| Email | sink · `sink.quota` | sendRatePerSec (user input, > 0; the seeds carry Appendix B's fixture assumptions, [GD-25]); emailsPerRequestShare (0–1) | Terminal | Account sending quota (user input [A]) | Per 1,000 emails | Delay |

TR-05 (timeouts, retries, circuit breaker) and REL-03 check the policies on the **calling** node, not on the sink.

### 2.9 Observability

The SystemCraft platform's own observability (pino logs, trace spans, the budget endpoint) is in [REPO-AND-STANDARDS.md](./REPO-AND-STANDARDS.md) §9. It is not a palette item. This section is about observability components **inside the designs users build**.

| Component | Variants | CL0 | CL1 | CL2 | CL3 | Purpose | Status |
|---|---|---|---|---|---|---|---|
| Logs and metrics | `observability.cloudwatch` [GD ID] | Logs and metrics | Dashboards and alarms | — | Cross-account | Operational visibility | P2 (`cost.only`) |
| Tracing | `observability.xray` [GD ID] | — | X-Ray or OpenTelemetry | — | — | Request tracing | P2 |
| Managed Prometheus and Grafana | `observability.prometheus` [GD ID] | — | — | Managed Prometheus and Grafana | — | Metrics at scale | P2 |
| Observability policy | Node policy (logs, metrics, tracing on a critical path) | — | — | — | — | Checked by OPS-01 and reviewer item J8 | OPS-01 P1; J8 P0 (reviewer) |

**Engine model.** `cost.only` components have no request-path traffic and add no latency. Their cost basis is GB ingested and stored, custom metrics and traces recorded. The engine never assumes observability exists, so a design without it is flagged by OPS-01 (P1) and J8, not by capacity.

### 2.10 Reliability and disaster recovery

| Capability | Where it lives | CL0 | CL1 | CL2 | CL3 | Status |
|---|---|---|---|---|---|---|
| Availability topology | Project setting `settings.availabilityZones` (1–3) | Single AZ | Multi-AZ (2–3) | Cell-based | Multi-region | **P0** setting; cell-based and multi-region P2 |
| Multi-AZ stateful tiers | `deployment` on relational, cache (replicas, Multi-AZ failover), search (nodes) | Single-AZ | Multi-AZ standby | Readable standbys or DB cluster | Global database | **P0** configuration |
| Replication | `readReplicas`, `replicasPerShard`; DynamoDB global tables | — | Async read replicas | Readable standbys | Cross-region | **P0** for replicas; global P2 |
| Backups and point-in-time recovery | Data policy `backup`, `pitr` (A§5.10) | Automated backups | PITR | Cross-region copies | — | **P0** as policy flags for the reviewer (J4); not priced at P0 (stated as a cost exclusion) |
| Failure tests | [A§9.4](../ARCHITECTURE.md#failure-tests) | Instance loss, cold cache, slowdown | Primary failure and zone loss | — | — | Scheduled in Stage 4 |
| Resilience sweep N+1 | A§9.5 | Fixed compute and worker pools | Relational primaries | — | — | Scheduled in Stage 4 |
| Durability classes | `system_of_record`, `durable_buffer`, `ephemeral` on each variant | — | — | — | — | **P0** (DATA-02, TR-09) |

**What the engine models at P0.**

- The +1 ms synchronous-standby write latency.
- Multi-AZ cost through the deployment's `billingFactor` on the chart lines (A§5.15).
- REL-01, REL-05 and REL-06 findings.
- Durability for DATA-02.
- Retention vs worst drain time (TR-09).

**Failure assumptions:** follow [A§9.4–9.5](../ARCHITECTURE.md#failure-tests), including whole-instance rounding on zone loss, the declared standby rule and unchanged paid capacity. A read replica is not a standby.

**Not modelled at all.** Recovery time and recovery point objectives (RTO/RPO) are only qualitative evidence in cards and reviewer findings. This is stated in the eval report's limitations.

### 2.11 Network and data transfer

| Item | Where it lives | Status | Cost basis | Engine treatment |
|---|---|---|---|---|
| Internet egress | Implicit cost line | **P0** | GB out to the internet, tiered (AWS reference: not in the chart) | Response bytes to internet clients per month, as defined in A§8.9 and the I1 fixture (A§8.12.1); appears as its own line with the official link |
| CDN egress | Part of the CDN cost | **P0** | Chart `cdn`, GB out; requests from the AWS reference | Replaces origin egress for edge-served reads |
| Public IPv4 addresses | Load balancer `publicIPv4Count` | **P0** | Address-hours (AWS reference: not in the chart) | One line per load balancer, quantity = addresses × hours (I1: 2 × 730 = 1,460 address-hours, one of its eight lines) |
| Inter-AZ transfer | Implicit cost line | P1 | GB between AZs | Not computed at P0 (stated as an engine limitation) |
| Inter-region transfer | Implicit cost line | P2 | GB between regions | Out of scope |
| NAT gateway | `network.nat` [GD ID] · `infra.network` | P1 | Chart `nat.base` gateway-months + `nat.data` GB processed (labelled Ohio, used as printed) | Cost only; COST-07 (VPC endpoints) is P1 |
| VPC endpoints | `network.vpcEndpoint` [GD ID] · `infra.network` | P1 (`add_vpc_endpoint` deferred, A§10.4.1) | Hours + GB processed | Cost only |
| Transit gateway, hybrid connectivity | — | P2 | — | — |

### 2.12 Cross-cutting policies (node or edge attributes, A§5.10)

| Group | Attributes | Engine or gate effect | Status |
|---|---|---|---|
| Resilience | `timeoutMs`, `retries {max, failureRate}`, `circuitBreaker`, bulkhead, `idempotent`, health check | Retries multiply attempts (`route.attempts`); policies satisfy TR-05, REL-03, REL-04, G4 predicates | **P0** |
| Scaling | `autoscaling {min, max, target}`, scheduled pre-warm, warm throughput | Autoscaled cost and replica counts per regime; SCL-05 | **P0** |
| Data | consistency, replication, partitionKey, hotKeyShare, TTL, backup and PITR, encryption | Read units, hot partitions, DATA-01, TR-16, J1, J6 | **P0** |
| Tenancy | Isolation model (silo, pool, bridge), `tenantKey`, per-tenant quota policy | TR-11–TR-13, TEN-01, TEN-02, J5 | **P0** (policies); traffic skew and isolation-cost modelling P1 |
| Traffic | `routing` (split or fan-out), weights, `callsPerRequest`, payload override | `route.split`, `route.fanout`, V9 weight normalisation | **P0** |

## 3. Connectivity rules (edge rules, V3) [GD-7]

### 3.1 Role of each variant

| Role | Variants |
|---|---|
| entry | `client.*` |
| edge | `cdn.*`, `waf.*`, `dns.globalAccelerator` |
| ingress | `apiGateway.*`, `loadBalancer.*`, `dns.route53` |
| compute | `compute.*`, `serverless.*`, `worker.*`, `realtime.*`, `streamProcessor.*` |
| orchestrator | none since D-47 |
| batch | none since D-47 |
| cache | `cache.*` |
| store | `rdbms.*`, `nosql.*`, `search.*`, `objectStorage.*` |
| buffer | `queue.*`, `stream.*` |
| fanout | `pubsub.*` |
| sink | none since D-47 |
| (no edges) | `cost.only` and `infra.network` components (`observability.*`, `security.*`, `network.*`) attach to nothing; their cost is configured on the node. They are P1/P2: when NAT or VPC endpoints become selectable (P1), add a standalone role to `NodeRole` through a contract change and exempt them from the V5 unreachable warning |

### 3.2 Ordered rule list (`core/catalog/data/edge-rules.json`)

An edge is valid when the **first** rule that matches its source role, target role and variant filters also lists the edge's `mode`. `modes[0]` is the default mode when the canvas (module 04) creates the edge. Anything unmatched is `E_EDGE_PAIR`, and the hint names the allowed targets or modes.

There is **one resolver**: `resolveEdgeRule()` in `core/catalog` ([CONTRACTS.md](./CONTRACTS.md) §3.2). The engine (V3), the canvas, the DSL parser and the fixtures all call it, so they can never disagree. Sync rules out of `entry` are restricted to request clients, which makes the scheduler **async-only** to every destination.

| # | From → to | Modes (default first) | Variant filter | Example from Appendix B |
|---|---|---|---|---|
| 1 | entry → edge | sync | from `client.*` | `shopper → cdn` (B.3) |
| 2 | entry → ingress | sync | from `client.*` | `client → gw` (B.1) |
| 3 | entry → compute | async | from `scheduler.*` | `cron → jobs` (B.4), `billcron → billjob` (B.6) |
| 4 | entry → compute | sync, async | from `client.*`, `source.batch` | Client → function URL |
| 5 | entry → orchestrator | async | from `scheduler.*`, `source.batch` | `cron → orch` (B.5) |
| 6 | entry → buffer | async | — | `files → fileq` (B.5) |
| 7 | entry → fanout | async | from `scheduler.*` | Schedule publishes to an event bus |
| 8 | entry → batch | async | from `scheduler.*` | Schedule starts a batch job |
| 9 | entry → store | sync | from `client.*`, `source.batch`; to `objectStorage.*` | `files → landing` (B.5); never a client → database edge |
| 10 | entry → sink | sync | from `client.*`; to `identity.*` | `users → idp` (B.6) |
| 11 | edge → edge | sync | — | `cdn → waf` (B.3) |
| 12 | edge → ingress | sync | — | `waf → gw` (B.3) |
| 13 | edge → compute | sync | — | CDN origin on compute |
| 14 | edge → store | sync | to `objectStorage.*` | `cdn → media` (B.4) |
| 15 | ingress → ingress | sync | — | `gw → lb`, `gw → room → lb` (B.1, B.3) |
| 16 | ingress → compute | sync, async | — | `lb → app` (B.1) |
| 17 | ingress → orchestrator | sync, async | — | Gateway → Express workflow |
| 18 | ingress → buffer | async | — | `ingest → stream` (B.5) |
| 19 | ingress → fanout | async | — | Gateway → SNS integration |
| 20 | ingress → store | sync | to `nosql.*` | Gateway service integration |
| 21 | ingress → sink | sync | to `identity.*` | Gateway authoriser → identity provider |
| 22 | compute → cache | sync | — | `app → cache` (B.1) |
| 23 | compute → store | sync, async | — | `app → db` (B.1) |
| 24 | compute → buffer | async | — | `checkout → orderq` (B.3) |
| 25 | compute → fanout | async | — | `api → events` (B.4) |
| 26 | compute → sink | sync, async | — | `orderw → pay` (B.3) |
| 27 | compute → compute | sync, async | — | Service-to-service call |
| 28 | compute → orchestrator | async, sync | — | `api → saga` (B.4) |
| 29 | compute → ingress | sync | — | Call through an internal load balancer |
| 30 | compute → batch | async | — | Start a job |
| 31 | orchestrator → compute | sync, async | — | Task invocation |
| 32 | orchestrator → batch | async | — | `orch → etl` (B.5) |
| 33 | orchestrator → buffer | async | — | `saga → hotelq` (B.4) |
| 34 | orchestrator → fanout | async | — | Workflow publishes an event |
| 35 | orchestrator → store | sync, async | — | Direct service integration |
| 36 | orchestrator → sink | sync, async | — | Direct call to a provider |
| 37 | cache → store | sync, async | — | `cache → db` miss path (B.1). **Async only for write-behind:** V7 accepts an async cache → store write edge only when the cache's `writePolicy` is `write-behind` |
| 38 | cache → cache | sync | — | L1 → L2 |
| 39 | buffer → compute | async | — | `orderq → orderw` (B.3) |
| 40 | buffer → batch | async | — | `fileq → etl` (B.5) |
| 41 | buffer → buffer | async | — | Stream → delivery; queue → DLQ |
| 42 | buffer → store | async | from `delivery.*` | `deliver → lake` (B.5) |
| 43 | fanout → buffer | async | — | `events → mailq` (B.4) |
| 44 | fanout → compute | async | — | SNS → function |
| 45 | fanout → sink | async | — | SNS → email |
| 46 | fanout → fanout | async | — | SNS → event bus |
| 47 | batch → store | sync, async | — | `etl → dw` (B.5) |
| 48 | batch → buffer | async | — | Job emits work items |
| 49 | batch → fanout | async | — | Job publishes completion |
| 50 | store → buffer | async | — | S3 event notification → queue |
| 51 | store → fanout | async | — | S3 event → SNS |
| 52 | store → compute | async | — | DynamoDB stream → function (CDC) |
| 53 | ingress → edge | sync | from `dns.route53` | Route 53 → CloudFront (errata 2026-12-27); a load balancer or gateway never leads back to the edge |

**Sinks have no outgoing rules.** A store's outgoing edges are async notifications or CDC only: each write to the store is one event on every one of them (A§8.4).

**Write-policy consistency (V7, engine).** These are node-configuration rules, so they live in validation, not in the pair table:

| `writePolicy` | Required route |
|---|---|
| `invalidate` | A separate write path from the caller to the store (B.1 `app → db`), required when the cache receives writes or its backing store does. A read-only lookup cache, whose inbound edges carry only reads and whose store receives no writes in the design (B.5 `refcache` over `ref`), needs none and counts zero invalidations (ARCHITECTURE errata 2026-12-18, recheck) |
| `write-through` | A **sync** cache → store write edge |
| `write-behind` | An **async** cache → store write edge. Writes are forwarded × `coalesceFactor` (0 < f ≤ 1, default 1.0 = no coalescing [GD], conservative until a workload states otherwise) |

Any mismatch is an `E_CACHE_WRITE_ROUTE` validation error that names the cache.

**Verification.**

- **Planning check (re-run after the 2026-12-18 review).** The ordered list above was checked by script, with first-match semantics, against every edge in Appendix B (B.1, B.3, B.4, B.5, B.6): **all 80 edges are accepted**.
  - **Rejected, as required:** client → relational or NoSQL, sink → compute, cache → compute, queue → external API, store → store, sync enqueue, and client → workflow (sync and async).
  - **Scheduler:** to compute, orchestrator, buffer, fanout and batch it is accepted **only** as async; to edge, ingress, object storage, identity, a database, a cache or an external API it is rejected in both modes.
  - **Cache:** an async cache → store edge is accepted by the pair table with default mode sync, and V7 then checks the write policy.
- **CI test (module 02, Stage 2).** `catalog/test/edge-rules.test.ts` repeats all of this through `resolveEdgeRule` and the Appendix B DSL parser, so a data change that rejects a reference edge, or accepts a sync scheduler call, fails CI.

## 4. MVP summary

A provider alias is not a capability level. Keep regional settings, prices, connection rules and selectable variants tied to the SystemCraft bundle. Do not import a generic database as PostgreSQL or reinterpret an unrecognised stream as a queue.

| Priority | Components | Module · stage |
|---|---|---|
| **P0 (13 palette items, A§5.8; the 8 the brief requires in bold)** | Client / traffic source · CDN · **API gateway** · **Load balancer** · **Compute (VM / containers)** · **Serverless function** · Worker / consumer · **In-memory cache** · **Relational database** · **NoSQL database** · Object storage · **Message queue / event broker** · External API (payment preset) | 02 Catalog (data, Stages 1–2) · 10 Knowledge (cards, Stages 2–4) |
| **P0-lite (11, A§5.9)** | WAF · Rate limiter / waiting room · Scheduler · Workflow · Pub/sub and event bus · Email · Identity · Search · Stream delivery · Batch ETL · Warehouse | 02 Catalog (data) · 10 Knowledge (cards) · Stage 3 |
| **P0 settings and policies** | Availability zones, deployment patterns, autoscaling, resilience, data, tenancy and traffic policies, durability classes, internet egress, public IPv4 | 03 Engine (behaviour) · 04 Editor (forms) |
| **P1** | Route 53 DNS · L1 cache · RDS Proxy · gateway response-cache effect · WebSocket gateway · internal ALB · NAT and VPC endpoints · inter-AZ transfer · OPS-01 · P99 latency | Only after all P0 items are green |
| **P2 (catalog or docs only)** | Global load balancer / Accelerator · service mesh · stream processor · DAX · DocumentDB · file storage (proposed) · Amazon MQ · security and observability services · multi-region and cell-based topologies · transit gateway | Not selectable at the MVP |

<a id="component-expansion"></a>
### 4.1 Promotion criteria for the additional families

These are **not** additional core-release palette items. Start with the [base chart](../pricing.html), document assumptions and use the normal supplementary AWS-reference process for gaps. Require §5 before selection.

| Tier and family | Configuration and behaviour | Price inputs and promotion check |
|---|---|---|
| P1 · WebSocket service (`realtime.websocket`, built in D-47) | Open connections, connection lifetime, reconnect rate, inbound and push message size/rate, recipients per push. Check connection and message limits separately. | `websocket` message units plus sourced connection minutes. Idle connected users still cost minutes. A broadcast must count every delivered copy, not one HTTP request. |
| P1 · Database pooler (`proxy.rdsProxy`) | Client concurrency, pool size, connection hold time and pinned connections. Show wait or exhaustion separately from database read/write demand. | `pooler` per billed vCPU-hour with reviewed deployment factors. Reducing client connections cannot repair primary write saturation. |
| P1 · DNS (`dns.route53`) | Zones, resolver population, TTL, cache misses, routing weights and health selection. D-47 moved the simple `loadBalancer.dns` here as `dns.route53`; no double billing. | `dns.zone`, `dns.query` and sourced health-check meters. Cached lookups must not bill one query per HTTP request. |
| P2 · Global traffic manager (`dns.globalAccelerator`, catalogued in D-47, benchmark needed) | Regional endpoints, health, traffic weights, failover delay and remaining regional capacity. Requires a multi-region graph. | Source accelerator hours and byte charges by region. Failure transfers demand only to healthy, eligible regions; do not assume spare capacity. |
| P2 · Stream processor (`streamProcessor.flink`, `streamProcessor.emrFlink`: catalogued in D-47, benchmark needed) | Partitions, parallelism, processing rate, state size, checkpoints and recovery. Track lag and replayed work separately from incoming events. | Source processing and state-storage meters. More workers than input partitions cannot increase partition-limited throughput. Not the `stream` delivery meter or batch `etl`. |
| P2 · Database acceleration (`cache.dax`, catalogued in D-47, benchmark needed) | DAX node count, DynamoDB backing table, read semantics, hit rate and write path. Strong reads bypass the cache for capacity accounting. | Source DAX node-hours plus residual table operations. Even full eligible hit rate cannot remove required writes or strong reads. |
| P2 · Service mesh | Add per-hop proxy overhead, replicas, CPU/memory and retry ownership to the service path. Do not create routing cycles. | Charge incremental compute or a sourced managed meter, not both for the same resource. Show a single retry expansion when the application also has a policy. |
| P2 · Observability (`observability.*`) | Ingested bytes, retention, distinct metrics, sampling and trace volume. Cost-only resources do not intercept request edges. | `logging`, `monitoring` plus sourced storage, queries and tracing. Verify sampled trace volume and metric cardinality. A billed log sink alone cannot satisfy an audit check. |

## 5. Adding a component (A§5.14, data only)

| Step | What | Module | CI check |
|---|---|---|---|
| 1 | Catalog entry: family, capability level, variant ID (`<family>.<variant>`), archetype, role, elasticity and durability classes, features | 02 Catalog (P0, P0-lite, P1) | Catalog schema; role present; ID unique; ID matches the `VariantId` pattern |
| 2 | Config schema (Zod) with defaults and ranges | Same | Schema compiles; defaults within ranges |
| 3 | Capacity and latency registry entries with source type, URL or rationale and `retrievedAt` (latency is checked like capacity) | 02 Catalog; a second person verifies | T-05 |
| 4 | **Meters:** every billable meter of the variant (`VariantDef.meters`) resolves to price IDs in `price-map.json` and the next pricing snapshot, or is listed in `costExclusions` with a reason. Stateful variants also declare their **deployments** (price selector, physical and readable instances) | 02 Catalog (price-ID mapping and snapshot) | T-04; every `priceId` resolves; no meter is unaccounted |
| 5 | **Family card:** the variant's palette family has one card (CONTRACTS §3.6 `ComponentCard`) whose facts are scoped by `variants` and `conditions`, with a profile and ≥ 3 sourced facts that apply to this variant, and a full per-variant rubric if the variant is in a P0 swap pair [GD-9]. A second reviewer is named | 10 Knowledge (author per [GD-13]) | Knowledge schema; reviewer ≠ author; the card lists the variant |
| 6 | Edge rules for its role (if a new role pattern is needed), swap targets and checklist hooks | 02 Catalog; 10 Knowledge for checklist hooks | Edge-rule test (§3.2) still accepts all Appendix B edges |
| 7 | A fixture test: one graph that uses the component computes without NaN and with every number derivable | Same | Golden or unit test |

A component missing any step is **not selectable** in the palette. `loadBundles` computes a derived `selectable` flag per variant from these checks (CONTRACTS §3.2), and the palette hides entries that fail them instead of showing a component the engine cannot price or size (A§14.5). The data CI check (`pnpm data:check`) lists every P0 and P0-lite variant that is not selectable. From Stage 2 it fails only on entries marked delivered; from Stage 4, when the family cards are complete, it fails on any ([ROADMAP, Stage 4](./ROADMAP.md#stage-4)). The Stage 1 palette runs on labelled stub data.

<a id="d47-palette"></a>
## 6. D-47 palette: field-level reference

Generated from `core/catalog/data` for the warehouse and the batch file source (added afterwards, rows 34 and 35) and the 33 components of `systemcraft-components-aws-reference.md` (D-47, 25 December 2026), in palette order and grouped as there (Source, Traffic, Compute, Storage). Each row lists where a reference field lives: **config** = `VariantDef.configSchema` and `defaults`; **limits** = `VariantDef.limits` (V11 and swap guards); **capacity** = `capacity.json` (utilisation dimensions and provider limits, each with its source type); **latency** = `latency.json` or `VariantDef.latency`; **meters** = `VariantDef.meters` → price IDs in the `org-chart-2026-12-18` snapshot. A variant marked *benchmark needed* is in the catalog, priced and modelled, but unselectable until the team records a labelled benchmark for the figure AWS does not publish (`pendingBenchmarks`).


### Source

| # | Component | Variant | Archetype · role | Config (defaults) | Limits | Capacity | Latency | Meters → price IDs | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Client | `client.web` Client | `source` · entry | share (1) | — | — | 0 ms delay [derived formula] | egress → `aws.dataTransfer.internetOut` | selectable · P0 CL0 |

### Traffic

| # | Component | Variant | Archetype · role | Config (defaults) | Limits | Capacity | Latency | Meters → price IDs | Status |
|---|---|---|---|---|---|---|---|---|---|
| 2 | CDN | `cdn.cloudfront` CloudFront | `cache.edge` · edge | cacheableFraction (0.6); edgeHitRatio (0.9); protocol (https); originResponseTimeoutSec (30); originConnectionTimeoutSec (10) | — | requests 250,000 rps [official quota]; bytesOut 18,750,000,000 bytes/s [official quota] | 1 ms delay [benchmark assumption] | egress → `chart.cdn`; requests → `aws.cloudfront.httpsRequests`, `aws.cloudfront.httpRequests` | selectable · P0 CL0 |
| 3 | Load balancer | `loadBalancer.alb` ALB | `router.elastic` · ingress | scheme (internetFacing); publicIPv4Count (2); requestsPerConnection (20); ruleCount (10); tiers lb.small, lb.medium, lb.large (default lb.medium) | — | requests/lb.small 1,000 rps [organiser assumption]; requests/lb.medium 5,000 rps [organiser assumption]; requests/lb.large 20,000 rps [organiser assumption]; lcuNewConnections 25 connections/s [official pricing definition]; lcuActiveConnections 3,000 connections/min [official pricing definition]; lcuProcessedGB 1 GB/hour [official pricing definition]; lcuRuleEvaluations 1,000 evaluations/s [official pricing definition] | lb.small 1 ms delay [organiser assumption]; lb.medium 1 ms delay [organiser assumption]; lb.large 1 ms delay [organiser assumption] | instance → `chart.lb.small`, `chart.lb.medium`, `chart.lb.large`; publicIPv4 → `aws.vpc.publicIPv4` | selectable · P0 CL2 |
| 4 | Load balancer | `loadBalancer.nlb` NLB | `router.elastic` · ingress | publicIPv4Count (2) | — | requests elastic rps [derived formula]; nlcuNewConnections 800 connections/s [official pricing definition]; nlcuActiveConnections 100,000 connections [official pricing definition]; nlcuProcessedGB 1 GB/hour [official pricing definition] | 0.3 ms delay [benchmark assumption] | hours → `aws.elb.nlb.hours`; nlcu → `aws.elb.nlb.nlcuHours`; publicIPv4 → `aws.vpc.publicIPv4` | selectable · P0 CL1 |
| 5 | API gateway | `apiGateway.rest` API Gateway (REST) | `router.quota` · ingress | throttleRps (10,000); usagePlans (off); apiKeys (off); requestValidation (off); cacheGB (0) | maxPayloadKB 10,240; maxDurationMs 29,000 | requests 10,000 rps [official quota]; burst 5,000 requests [official quota]; integrationTimeoutMs 29,000 ms [official quota] | 6 ms delay [organiser assumption] | requests → `aws.apigw.rest.requests`; cache → `aws.apigw.rest.cache.0_5`, `aws.apigw.rest.cache.1_6`, `aws.apigw.rest.cache.6_1`, `aws.apigw.rest.cache.13_5`, `aws.apigw.rest.cache.28_4`, `aws.apigw.rest.cache.58_2`, `aws.apigw.rest.cache.118`, `aws.apigw.rest.cache.237` | selectable · P0 CL1 |
| 6 | API gateway | `apiGateway.http` API Gateway (HTTP) | `router.quota` · ingress | throttleRps (10,000); usagePlans (off); apiKeys (off); authoriser (none); requestValidation (off) | maxPayloadKB 10,240; maxDurationMs 30,000 | requests 10,000 rps [official quota]; burst 5,000 requests [official quota]; integrationTimeoutMs 30,000 ms [official quota] | 5 ms delay [organiser assumption] | requests → `chart.apigw` | selectable · P0 CL0 |
| 7 | WAF / DDoS | `waf.webAcl` WAF | `filter` · edge | ruleCount (5); blockShare (0); wcu (1,500); botControl (off); shieldAdvanced (off); shieldProtects (elb) | — | requests elastic rps [derived formula]; wcu 5,000 WCU [official pricing definition] | 1 ms delay [benchmark assumption] | acl → `chart.waf.acl`; rules → `chart.waf.rule`; requests → `chart.waf.request`, `aws.waf.requests.wcu2000`, `aws.waf.requests.wcu2500`, `aws.waf.requests.wcu3000`, `aws.waf.requests.wcu3500`, `aws.waf.requests.wcu4000`, `aws.waf.requests.wcu4500`, `aws.waf.requests.wcu5000`; botControl → `aws.waf.botControl.monthly`; botControlRequests → `aws.waf.botControl.requests`; shieldAdvanced → `aws.shield.advanced.monthly`; shieldDataTransfer → `aws.shield.advanced.dtOut.elb`, `aws.shield.advanced.dtOut.cloudfront`, `aws.shield.advanced.dtOut.eip`, `aws.shield.advanced.dtOut.globalAccelerator` | selectable · P0-lite CL1 |
| 8 | DNS / global traffic | `dns.route53` Route 53 | `router.dns` · ingress | queriesPerMonth; routingPolicy (simple); aliasRecords (off); hostedZones (1); healthChecks (0); externalHealthChecks (0); healthCheckOptions (0); externalHealthCheckOptions (0); healthCheckProtocol (http); healthCheckIntervalSec (30); trafficPolicyRecords (0) | — | queries elastic qps [derived formula]; healthyCheckerShare 0.18 share of checkers [official spec]; httpConnectTimeoutSec 4 s [official spec]; httpResponseTimeoutSec 2 s [official spec]; tcpConnectTimeoutSec 10 s [official spec]; healthCheckIntervalSec 30 s [official spec] | 0 ms delay [derived formula] | hostedZones → `chart.dns.zone`; queries → `chart.dns.query`, `aws.route53.queries.latency`, `aws.route53.queries.geo`, `aws.route53.queries.alias`; healthChecks → `aws.route53.healthCheck.aws`; externalHealthChecks → `aws.route53.healthCheck.external`; healthCheckOptions → `aws.route53.healthCheck.option`; externalHealthCheckOptions → `aws.route53.healthCheck.optionExternal`; trafficPolicyRecords → `aws.route53.trafficFlow` | selectable · P0 CL1 |
| 9 | DNS / global traffic | `dns.globalAccelerator` Global Accelerator | `router.elastic` · edge | listeners (1); endpointGroups (1) | — | requests elastic rps [derived formula]; endpointGroups 42 endpoint groups [official quota]; listeners 10 listeners [official quota]; accelerators 20 accelerators [official quota] | 0 ms delay (variant default) | hours → `aws.globalAccelerator.hours`; dataTransferPremium → `aws.globalAccelerator.dtPremium.naNa` | benchmark needed: latency |

### Compute

| # | Component | Variant | Archetype · role | Config (defaults) | Limits | Capacity | Latency | Meters → price IDs | Status |
|---|---|---|---|---|---|---|---|---|---|
| 10 | Compute service | `compute.fargate` ECS (Fargate) | `pool.instances` · compute | replicas (2); cpuMsPerRequest (4); ioOverheadMs (0); arch (x86); isolation; tiers compute.small, compute.medium, compute.large (default compute.medium) | — | cpu/compute.small 250 rps [organiser assumption]; cpu/compute.medium 500 rps [organiser assumption]; cpu/compute.large 1,000 rps [organiser assumption] | compute.small 16 ms mmc [organiser assumption]; compute.medium 16 ms mmc [organiser assumption]; compute.large 16 ms mmc [organiser assumption] | instance → `chart.compute.small`, `chart.compute.medium`, `chart.compute.large` | selectable · P0 CL1 |
| 11 | Compute service | `compute.ec2` ECS (EC2) | `pool.instances` · compute | replicas (2); cpuMsPerRequest (4); ioOverheadMs (0); arch (x86); isolation; tiers vm.t4g.micro, vm.t4g.small, vm.t4g.medium, vm.t4g.large, vm.t4g.xlarge, vm.t3.micro, vm.t3.small, vm.t3.medium, vm.t3.large, vm.t3.xlarge, vm.m7g.medium, vm.m7g.large, vm.m7g.xlarge, vm.m7g.2xlarge, vm.c7g.medium, vm.c7g.large, vm.r7g.medium, vm.r7g.large, vm.r7g.xlarge, vm.r7g.2xlarge (default vm.m7g.large) | — | cpu/vm.t4g.micro 500 rps [organiser assumption]; cpu/vm.t4g.small 500 rps [organiser assumption]; cpu/vm.t4g.medium 500 rps [organiser assumption]; cpu/vm.t4g.large 500 rps [organiser assumption]; cpu/vm.t4g.xlarge 1,000 rps [organiser assumption]; cpu/vm.t3.micro 500 rps [organiser assumption]; cpu/vm.t3.small 500 rps [organiser assumption]; cpu/vm.t3.medium 500 rps [organiser assumption]; cpu/vm.t3.large 500 rps [organiser assumption]; cpu/vm.t3.xlarge 1,000 rps [organiser assumption]; cpu/vm.m7g.medium 250 rps [organiser assumption]; cpu/vm.m7g.large 500 rps [organiser assumption]; cpu/vm.m7g.xlarge 1,000 rps [organiser assumption]; cpu/vm.m7g.2xlarge 2,000 rps [organiser assumption]; cpu/vm.c7g.medium 250 rps [organiser assumption]; cpu/vm.c7g.large 500 rps [organiser assumption]; cpu/vm.r7g.medium 250 rps [organiser assumption]; cpu/vm.r7g.large 500 rps [organiser assumption]; cpu/vm.r7g.xlarge 1,000 rps [organiser assumption]; cpu/vm.r7g.2xlarge 2,000 rps [organiser assumption] | 16 ms mmc [organiser assumption] | instance → `chart.vm.t4g.micro`, `chart.vm.t4g.small`, `chart.vm.t4g.medium`, `chart.vm.t4g.large`, `chart.vm.t4g.xlarge`, `chart.vm.t3.micro`, `chart.vm.t3.small`, `chart.vm.t3.medium`, `chart.vm.t3.large`, `chart.vm.t3.xlarge`, `chart.vm.m7g.medium`, `chart.vm.m7g.large`, `chart.vm.m7g.xlarge`, `chart.vm.m7g.2xlarge`, `chart.vm.c7g.medium`, `chart.vm.c7g.large`, `chart.vm.r7g.medium`, `chart.vm.r7g.large`, `chart.vm.r7g.xlarge`, `chart.vm.r7g.2xlarge` | selectable · P0 CL1 |
| 12 | Compute service | `compute.eks` EKS | `pool.instances` · compute | replicas (2); cpuMsPerRequest (4); ioOverheadMs (0); arch (x86); isolation; kubernetesSupport (standard); tiers vm.t4g.micro, vm.t4g.small, vm.t4g.medium, vm.t4g.large, vm.t4g.xlarge, vm.t3.micro, vm.t3.small, vm.t3.medium, vm.t3.large, vm.t3.xlarge, vm.m7g.medium, vm.m7g.large, vm.m7g.xlarge, vm.m7g.2xlarge, vm.c7g.medium, vm.c7g.large, vm.r7g.medium, vm.r7g.large, vm.r7g.xlarge, vm.r7g.2xlarge (default vm.m7g.large) | — | cpu/vm.t4g.micro 500 rps [organiser assumption]; cpu/vm.t4g.small 500 rps [organiser assumption]; cpu/vm.t4g.medium 500 rps [organiser assumption]; cpu/vm.t4g.large 500 rps [organiser assumption]; cpu/vm.t4g.xlarge 1,000 rps [organiser assumption]; cpu/vm.t3.micro 500 rps [organiser assumption]; cpu/vm.t3.small 500 rps [organiser assumption]; cpu/vm.t3.medium 500 rps [organiser assumption]; cpu/vm.t3.large 500 rps [organiser assumption]; cpu/vm.t3.xlarge 1,000 rps [organiser assumption]; cpu/vm.m7g.medium 250 rps [organiser assumption]; cpu/vm.m7g.large 500 rps [organiser assumption]; cpu/vm.m7g.xlarge 1,000 rps [organiser assumption]; cpu/vm.m7g.2xlarge 2,000 rps [organiser assumption]; cpu/vm.c7g.medium 250 rps [organiser assumption]; cpu/vm.c7g.large 500 rps [organiser assumption]; cpu/vm.r7g.medium 250 rps [organiser assumption]; cpu/vm.r7g.large 500 rps [organiser assumption]; cpu/vm.r7g.xlarge 1,000 rps [organiser assumption]; cpu/vm.r7g.2xlarge 2,000 rps [organiser assumption] | 16 ms mmc [organiser assumption] | instance → `chart.vm.t4g.micro`, `chart.vm.t4g.small`, `chart.vm.t4g.medium`, `chart.vm.t4g.large`, `chart.vm.t4g.xlarge`, `chart.vm.t3.micro`, `chart.vm.t3.small`, `chart.vm.t3.medium`, `chart.vm.t3.large`, `chart.vm.t3.xlarge`, `chart.vm.m7g.medium`, `chart.vm.m7g.large`, `chart.vm.m7g.xlarge`, `chart.vm.m7g.2xlarge`, `chart.vm.c7g.medium`, `chart.vm.c7g.large`, `chart.vm.r7g.medium`, `chart.vm.r7g.large`, `chart.vm.r7g.xlarge`, `chart.vm.r7g.2xlarge`; cluster → `chart.k8s.cluster`, `aws.eks.extendedSupport` | selectable · P0 CL2 |
| 13 | Serverless function | `serverless.lambda` Lambda | `pool.concurrency` · compute | memoryMB (512); durationMs (28); reservedConcurrency; provisionedConcurrency (0); coldStartRate (0.01); arch (x86); isolation | maxPayloadKB 6,144; maxResponseKB 204,800; maxDurationMs 1,800,000 | concurrency 1,000 executions [official quota]; scalingRate 1,000 environments per 10 s [official quota]; asyncPayloadKB 1,024 KB [official quota]; timeoutSec 1,800 s [official quota] | 2 ms mmc [derived formula] | requests → `chart.function`, `aws.lambda.requests`; duration → `aws.lambda.duration.x86`, `aws.lambda.duration.arm`; provisioned → `aws.lambda.provisioned.x86`, `aws.lambda.provisioned.arm` | selectable · P0 CL0 |
| 14 | Worker / consumer | `worker.lambda` Lambda (Worker) | `pool.concurrency` · compute | memoryMB (512); durationMs (28); batchSize (10); maxConcurrency; arch (x86); isolation | maxPayloadKB 6,144; maxResponseKB 204,800; maxDurationMs 1,800,000 | concurrency 1,000 executions [official quota]; scalingRate 1,000 environments per 10 s [official quota]; asyncPayloadKB 1,024 KB [official quota]; timeoutSec 1,800 s [official quota] | 2 ms mmc [derived formula] | requests → `chart.function`, `aws.lambda.requests`; duration → `aws.lambda.duration.x86`, `aws.lambda.duration.arm` | selectable · P0 CL1 |
| 15 | Worker / consumer | `worker.fargate` ECS Worker | `pool.instances` · compute | replicas (2); cpuMsPerRequest (4); ioOverheadMs (0); arch (x86); batchSize (10); consumersPerReplica (1); visibilityTimeoutSec (30); drainCapMps; isolation; tiers worker (default worker) | — | cpu/worker 500 rps [organiser assumption] | worker 16 ms mmc [organiser assumption] | instance → `chart.worker` | selectable · P0 CL1 |
| 16 | WebSocket gateway | `realtime.websocket` API Gateway (WebSocket) | `router.connections` · ingress | connections (1,000); connectionDurationSec (7,200) | maxPayloadKB 128; maxMessageKB 128; maxFrameKB 32; maxConnectionMs 7,200,000; idleTimeoutMs 600,000 | requests 10,000 messages/s [official quota]; newConnections 500 connections/s [official quota]; concurrentConnections 3,600,000 connections [derived formula] | 5 ms delay [organiser assumption] | messages → `chart.websocket`; connectionMinutes → `aws.apigw.websocket.connectionMinutes` | selectable · P0 CL1 |
| 17 | Stream processor | `streamProcessor.flink` Kinesis Data Analytics | `pool.partitioned` · compute | kpus (2); parallelismPerKpu (1); backupGB (0) | — | kpus 64 KPUs [official quota] | 0 ms delay (variant default) | kpuHours → `aws.flink.kpuHours`; runningStorage → `aws.flink.runningStorage`; backupGB → `aws.flink.backups` | benchmark needed: throughput, latency |
| 18 | Stream processor | `streamProcessor.emrFlink` EMR (Flink) | `pool.partitioned` · compute | instances (3); taskInstances (2); slotsPerInstance (1); primaryNodes (1); tiers emr.m5.xlarge, emr.m7g.xlarge, emr.r7g.xlarge (default emr.m7g.xlarge) | — | instancesPerGroup 2,000 instances [official quota]; clusters 500 clusters [official quota]; runJobFlow 10 requests/s [official quota]; minimumChargeSec 60 s [official pricing definition] | 0 ms delay (variant default) | emr → `aws.emr.m5.xlarge`, `aws.emr.m7g.xlarge`, `aws.emr.r7g.xlarge`; ec2 → `aws.ec2.m5.xlarge`, `chart.vm.m7g.xlarge`, `chart.vm.r7g.xlarge`; excluded: EBS volumes on the EMR instances are not priced; Spot can cut the EC2 part by up to 90% | benchmark needed: throughput, latency |

### Storage

| # | Component | Variant | Archetype · role | Config (defaults) | Limits | Capacity | Latency | Meters → price IDs | Status |
|---|---|---|---|---|---|---|---|---|---|
| 19 | Cache | `cache.redis` ElastiCache (Redis) | `cache.distributed` · cache | shards (1); replicasPerShard (1); hitRatio (0.75); writePolicy (invalidate); coalesceFactor (1); readFromReplica (off); workingSetGB; isolation; tenantKey; engine (valkey); durability (none); tiers cache.small, cache.medium, cache.large (default cache.medium) | maxNodesPerCluster 90 | ops/cache.small 10,000 ops/s [organiser assumption]; ops/cache.medium 30,000 ops/s [organiser assumption]; ops/cache.large 60,000 ops/s [organiser assumption]; nodesPerShard 6 nodes [official quota]; nodesPerCluster 90 nodes [official quota] | cache.small 0.9 ms mmc [organiser assumption]; cache.medium 0.9666666666666667 ms mmc [organiser assumption]; cache.large 0.9833333333333333 ms mmc [organiser assumption] | nodes → `chart.cache.small`, `chart.cache.medium`, `chart.cache.large`, `aws.elasticache.redis.t4g.medium`, `aws.elasticache.redis.m7g.large`, `aws.elasticache.redis.r7g.large`; durability → `aws.elasticache.syncDurability.m7g.large`, `aws.elasticache.syncDurability.r7g.large` | selectable · P0 CL1 |
| 20 | Cache | `cache.memcached` ElastiCache (Memcached) | `cache.distributed` · cache | shards (1); hitRatio (0.75); tiers memcached.t4g.medium, memcached.m7g.large, memcached.r7g.large (default memcached.t4g.medium) | maxNodesPerCluster 60 | nodesPerCluster 60 nodes [official quota] | 0 ms delay (variant default) | nodes → `aws.elasticache.memcached.t4g.medium`, `aws.elasticache.memcached.m7g.large`, `aws.elasticache.memcached.r7g.large` | benchmark needed: throughput, latency |
| 21 | Cache | `cache.dax` DynamoDB DAX | `cache.distributed` · cache | shards (1); replicasPerShard (1); hitRatio (0.75); tiers dax.t3.small, dax.t3.medium, dax.r5.large, dax.r5.xlarge (default dax.t3.medium) | — | — | 0 ms delay (variant default) | nodes → `aws.dax.t3.small`, `aws.dax.t3.medium`, `aws.dax.r5.large`, `aws.dax.r5.xlarge` | benchmark needed: throughput, latency |
| 22 | Relational database | `rdbms.postgres` RDS (PostgreSQL) | `store.primaryReplica` · store | deployment (multiAzInstance); readReplicas (0); storageGB (100); poolSizePerClient (10); isolation; tenantKey; backupStorageGB (0); tiers sql.small, sql.medium, sql.large (default sql.small) | — | ops/sql.small 500 ops/s [organiser assumption]; ops/sql.medium 1,500 ops/s [organiser assumption]; ops/sql.large 3,000 ops/s [organiser assumption]; replicaOps 1,500 ops/s [organiser assumption]; connections rdbms.maxConnections connections [derived formula] | sql.small 1 ms mmc [organiser assumption]; sql.medium 3.666666666666667 ms mmc [organiser assumption]; sql.large 3.666666666666667 ms mmc [organiser assumption] | instance → `chart.sql.small`, `chart.sql.medium`, `chart.sql.large`; storage → `chart.sql.storage`; replicas → `chart.sql.replica`; backupStorageGB → `aws.rds.postgres.backup` | selectable · P0 CL0 |
| 23 | Relational database | `rdbms.mysql` RDS (MySQL) | `store.primaryReplica` · store | deployment (multiAzInstance); readReplicas (0); storageGB (100); poolSizePerClient (10); isolation; tenantKey; backupStorageGB (0); tiers sql.small, sql.medium, sql.large (default sql.small) | — | ops/sql.small 500 ops/s [organiser assumption]; ops/sql.medium 1,500 ops/s [organiser assumption]; ops/sql.large 3,000 ops/s [organiser assumption]; replicaOps 1,500 ops/s [organiser assumption]; connections rdbms.maxConnections connections [derived formula] | sql.small 1 ms mmc [organiser assumption]; sql.medium 3.666666666666667 ms mmc [organiser assumption]; sql.large 3.666666666666667 ms mmc [organiser assumption] | instance → `chart.sql.small`, `chart.sql.medium`, `chart.sql.large`; storage → `chart.sql.storage`; replicas → `chart.sql.replica`; backupStorageGB → `aws.rds.mysql.backup` | selectable · P0 CL0 |
| 24 | Relational database | `rdbms.aurora` Aurora (PostgreSQL) | `store.primaryReplica` · store | readReplicas (1; no `deployment`, errata 2026-12-27); storageGB (100); poolSizePerClient (10); isolation; tenantKey; storageConfiguration (ioOptimized); tiers aurora.t4g.medium, aurora.r6g.large, aurora.r6g.xlarge, aurora.r6g.2xlarge (default aurora.r6g.large) | — | ops/aurora.t4g.medium 500 ops/s [derived formula]; ops/aurora.r6g.large 1,500 ops/s [derived formula]; ops/aurora.r6g.xlarge 3,000 ops/s [derived formula]; ops/aurora.r6g.2xlarge 6,000 ops/s [derived formula]; connections rdbms.maxConnections connections [derived formula] | aurora.t4g.medium 1 ms mmc [derived formula]; aurora.r6g.large 3.666666666666667 ms mmc [derived formula]; aurora.r6g.xlarge 3.666666666666667 ms mmc [derived formula]; aurora.r6g.2xlarge 3.666666666666667 ms mmc [derived formula] | instance → `aws.rds.aurora.db.t4g.medium`, `aws.rds.aurora.standard.db.t4g.medium`, `aws.rds.aurora.db.r6g.large`, `aws.rds.aurora.standard.db.r6g.large`, `aws.rds.aurora.db.r6g.xlarge`, `aws.rds.aurora.standard.db.r6g.xlarge`, `aws.rds.aurora.db.r6g.2xlarge`, `aws.rds.aurora.standard.db.r6g.2xlarge`; storage → `aws.rds.aurora.storage`, `aws.rds.aurora.standard.storage`; replicas → `aws.rds.aurora.db.t4g.medium`, `aws.rds.aurora.standard.db.t4g.medium`, `aws.rds.aurora.db.r6g.large`, `aws.rds.aurora.standard.db.r6g.large`, `aws.rds.aurora.db.r6g.xlarge`, `aws.rds.aurora.standard.db.r6g.xlarge`, `aws.rds.aurora.db.r6g.2xlarge`, `aws.rds.aurora.standard.db.r6g.2xlarge`; io → `aws.rds.aurora.standard.io` | selectable · P0 CL2 |
| 25 | Relational database | `rdbms.auroraMysql` Aurora (MySQL) | `store.primaryReplica` · store | readReplicas (1; no `deployment`, errata 2026-12-27); storageGB (100); poolSizePerClient (10); isolation; tenantKey; storageConfiguration (ioOptimized); tiers auroraMysql.t4g.medium, auroraMysql.r6g.large, auroraMysql.r6g.xlarge, auroraMysql.r6g.2xlarge (default auroraMysql.r6g.large) | — | ops/auroraMysql.t4g.medium 500 ops/s [derived formula]; ops/auroraMysql.r6g.large 1,500 ops/s [derived formula]; ops/auroraMysql.r6g.xlarge 3,000 ops/s [derived formula]; ops/auroraMysql.r6g.2xlarge 6,000 ops/s [derived formula] | auroraMysql.t4g.medium 1 ms mmc [derived formula]; auroraMysql.r6g.large 3.666666666666667 ms mmc [derived formula]; auroraMysql.r6g.xlarge 3.666666666666667 ms mmc [derived formula]; auroraMysql.r6g.2xlarge 3.666666666666667 ms mmc [derived formula] | instance → `aws.rds.auroraMysql.db.t4g.medium`, `aws.rds.auroraMysql.standard.db.t4g.medium`, `aws.rds.auroraMysql.db.r6g.large`, `aws.rds.auroraMysql.standard.db.r6g.large`, `aws.rds.auroraMysql.db.r6g.xlarge`, `aws.rds.auroraMysql.standard.db.r6g.xlarge`, `aws.rds.auroraMysql.db.r6g.2xlarge`, `aws.rds.auroraMysql.standard.db.r6g.2xlarge`; storage → `aws.rds.auroraMysql.storage`, `aws.rds.auroraMysql.standard.storage`; replicas → `aws.rds.auroraMysql.db.t4g.medium`, `aws.rds.auroraMysql.standard.db.t4g.medium`, `aws.rds.auroraMysql.db.r6g.large`, `aws.rds.auroraMysql.standard.db.r6g.large`, `aws.rds.auroraMysql.db.r6g.xlarge`, `aws.rds.auroraMysql.standard.db.r6g.xlarge`, `aws.rds.auroraMysql.db.r6g.2xlarge`, `aws.rds.auroraMysql.standard.db.r6g.2xlarge`; io → `aws.rds.auroraMysql.standard.io` | selectable · P0 CL2 |
| 26 | Search | `search.opensearch` OpenSearch | `pool.instances` · store | replicas (1); cpuMsPerRequest (10); storageGB (100); isolation; tenantKey; vectorDimensions (0); vectorCount (0); hnswM (16); tiers search (default search) | — | cpu/search 200 rps [benchmark assumption]; vectorMemory search.knnMemory bytes [official spec]; hnswBytesPerVector search.hnswBytes bytes [official spec] | search 1 ms mmc [benchmark assumption] | instance → `chart.search`; storage → `aws.opensearch.gp3Storage` | selectable · P0-lite CL0 |
| 27 | NoSQL database | `nosql.dynamodb` DynamoDB | `store.requestUnits` · store | capacityMode (onDemand); readConsistency (eventual); itemSizeKB; transactionalShare (0); gsiCount (0); hotKeyShare (0); storageGB (10); isolation; tenantKey; tableClass (standard) | maxItemKB 400 | tableReads 40,000 RRU/s [official quota]; tableWrites 40,000 WRU/s [official quota]; partitionReads 3,000 RCU/s [official quota]; partitionWrites 1,000 WCU/s [official quota]; accountReads 80,000 RCU [official quota]; accountWrites 80,000 WCU [official quota] | 5 ms delay [organiser assumption] | reads → `chart.nosql.read`, `aws.dynamodb.rcuHour`, `aws.dynamodb.ia.reads`, `aws.dynamodb.ia.rcuHour`; writes → `chart.nosql.write`, `aws.dynamodb.wcuHour`, `aws.dynamodb.ia.writes`, `aws.dynamodb.ia.wcuHour`; storage → `chart.nosql.storage` | selectable · P0 CL0 |
| 28 | Event stream | `stream.msk` MSK (Kafka) | `buffer.stream` · buffer | brokers (2); partitions (6); storageGB (100); replicationFactor (2); tiers broker.small, broker.medium, broker.large, express.m7g.large, express.m7g.xlarge (default broker.small) | — | brokerRequests/broker.small 1,000 messages/s [organiser assumption]; brokerRequests/broker.medium 10,000 messages/s [organiser assumption]; brokerRequests/broker.large 20,000 messages/s [organiser assumption]; partitionsPerBroker/broker.small 300 partitions [official spec]; partitionsPerBroker/broker.medium 1,000 partitions [official spec]; partitionsPerBroker/broker.large 1,000 partitions [official spec]; brokerIngressBytes/express.m7g.large 15,600,000 bytes/s [official spec]; brokerEgressBytes/express.m7g.large 31,200,000 bytes/s [official spec]; brokerIngressBytes/express.m7g.xlarge 31,200,000 bytes/s [official spec]; brokerEgressBytes/express.m7g.xlarge 62,500,000 bytes/s [official spec] | 5 ms delay [organiser assumption] | brokers → `chart.broker.small`, `chart.broker.medium`, `chart.broker.large`, `aws.msk.express.m7g.large`, `aws.msk.express.m7g.xlarge`; storage → `aws.msk.storage`, `aws.msk.express.storage`; dataIn → `aws.msk.express.dataIn` | selectable · P0 CL2 |
| 29 | Event stream | `stream.kinesis` Kinesis Data Streams | `buffer.stream` · buffer | shards (1); retentionSec (86,400); capacityMode (provisioned); efoConsumers (0) | maxPayloadKB 10,240; maxRecordKB 10,240 | shardRecords 1,000 records/s [official quota]; shardWriteBytes 1,048,576 bytes/s [official quota]; shardReadBytes 2,097,152 bytes/s [official quota]; onDemandWriteBytes 10,000,000,000 bytes/s [official quota]; onDemandReadBytes 20,000,000,000 bytes/s [official quota]; consumers 20 consumers [official quota] | 10 ms delay [benchmark assumption] | shards → `chart.stream`; putUnits → `aws.kinesis.putPayloadUnits`; streamHours → `aws.kinesis.onDemand.streamHours`; ingress → `aws.kinesis.onDemand.ingressGB`, `aws.kinesis.onDemandAdvantage.ingressGB`; egress → `aws.kinesis.onDemand.egressGB`, `aws.kinesis.onDemandAdvantage.egressGB`; efoHours → `aws.kinesis.efo.consumerShardHours`; efoData → `aws.kinesis.efo.dataRetrieved` | selectable · P0 CL1 |
| 30 | Message queue | `queue.sqs` SQS | `buffer.queue` · buffer | batchSize (10); retentionSec (345,600); dlq (on); maxReceives (5); role (processing); queueType (standard); highThroughput (off) | maxPayloadKB 1,024; maxMessageKB 1,024 | steadyDrain queue.drain messages/s [derived formula]; inFlight 120,000 messages [official quota]; maxDelaySec 900 s [official quota]; throughput 3,000 messages/s [official quota]; highThroughput 700,000 messages/s [official quota] | 10 ms delay [benchmark assumption] | requests → `aws.sqs.fifo.requests`, `chart.dlq`, `chart.queue` | selectable · P0 CL0 |
| 31 | Pub/sub | `pubsub.sns` SNS | `router.fanout` · fanout | topicType (standard); emailSubscribers (0) | maxPayloadKB 1,024; maxMessageKB 1,024 | requests 30,000 publishes/s [official quota]; fifoTopic 3,000 messages/s [official quota]; messageKB 256 KB [official quota] | 10 ms delay [benchmark assumption] | publishes → `chart.pubsub`; deliveriesHttp → `aws.sns.delivery.http`; deliveriesFirehose → `aws.sns.delivery.firehose`; deliveriesSqsLambda → `aws.sns.delivery.sqsLambda`; deliveriesEmail → `aws.sns.delivery.email` | selectable · P0-lite CL0 |
| 32 | Pub/sub | `pubsub.eventbridge` EventBridge | `router.fanout` · fanout | — | maxPayloadKB 1,024; maxMessageKB 1,024 | requests 10,000 events/s [official quota]; invocations 18,750 invocations/s [official quota]; requestBytes 1,048,576 bytes [official quota] | 10 ms delay [benchmark assumption] | events → `aws.eventbridge.customEvents` | selectable · P0-lite CL0 |
| 33 | Object storage | `objectStorage.s3` S3 | `store.requestQuota` · store | storageGB (100); prefixes (1); isolation; tenantKey | — | writes 3,500 requests/s [official quota]; reads 5,500 requests/s [official quota] | 100 ms delay [official spec] | storage → `chart.objectstore`; puts → `aws.s3.putRequests`; gets → `aws.s3.getRequests` | selectable · P0 CL0 |
| 34 | Data warehouse | `warehouse.redshiftServerless` Redshift Serverless | `batch.window` · store | rpus (8); hoursPerRun (1) | — | 5,000 records/s per RPU [benchmark assumption] | 0 ms delay [derived formula] | rpuHours → `chart.warehouse` | selectable · P0-lite CL0 (errata 2026-12-25) |
| 35 | Batch files | `source.batch` File drops (batch) | `source.batch` · entry | — | — | — | 0 ms delay [derived formula] | — | selectable · P0 CL0 (errata 2026-12-25) |

### Boundaries

Boundaries are graph groups, not components (CONTRACTS §3.1 `GroupSpec.kind`): `region` (with `regionCode`), `az`, `vpc`, `cell` and `subsystem`. An edge between two `az` groups bills `aws.dataTransfer.interAz` ($0.01 per GB out and $0.01 in); an edge from us-east-1 into a `region` group with another `regionCode` bills `aws.dataTransfer.interRegion.use2` ($0.01), `.usw2` or `.euw1` ($0.02). The zone-loss test uses `settings.availabilityZones` as before.

### Renamed and removed variant IDs

**Stand-ins.** What the palette has no component for is drawn with one it has, and the node's `standsFor` says what it is (`core/domain/src/stand-ins.ts`):

| Stands for | Drawn with | Read by the checks as |
|---|---|---|
| `payment` | ECS (Fargate) | A payment provider outside the system |
| `third_party` | ECS (Fargate) | An outside API |
| `schedule` | Client | A schedule, not a customer |
| `workflow` | Lambda | A workflow orchestrator |

Email needs no mark: an SNS topic with an email subscription is one.

Documents saved before D-47 still load where a replacement exists: the engine, the knowledge graph and the editor read each renamed ID as its replacement (`aliases.json`) and the engine reports `I_VARIANT_RENAMED`. Removed components have no replacement and fail validation with `E_UNKNOWN_TYPE`: `source.batch`, `scheduler.eventbridge`, `limiter.rate`, `limiter.waitingRoom`, `workflow.stepFunctions`, `batch.glue`, `delivery.firehose`, `cache.redisServerless`, `warehouse.redshiftServerless`, `external.api`, `external.payment`, `email.ses` and `identity.cognito`.

| Renamed | Now | Settings carried over |
|---|---|---|
| `client.mobile` | `client.web` | — |
| `client.partner` | `client.web` | — |
| `loadBalancer.dns` | `dns.route53` | — |
| `apiGateway.websocket` | `realtime.websocket` | — |
| `eventBus.eventbridge` | `pubsub.eventbridge` | — |
| `queue.sqsFifo` | `queue.sqs` | queueType fifo |

