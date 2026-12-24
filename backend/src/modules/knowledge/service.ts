import { type Executor, schema } from '@systemcraft/db';
import {
  AppError,
  type ArchitectureDoc,
  architectureDocSchema,
  type ComputedFinding,
  computedFindingSchema,
  type ConfirmedRequirement,
  type Counterfactual,
  type CoverageReport,
  type Finding,
  isMoveError,
  type KnowledgeSubset,
  type PolicyContext,
  type ValidResult,
} from '@systemcraft/domain';
import { knowledgeSubset, policyFor, swapGuard, TRAIT_THRESHOLDS } from '@systemcraft/knowledge';
import { applyMove } from '@systemcraft/optimizer';
import { checklist, compareFindings, coverage } from '@systemcraft/quality';
import { swapMove } from '@systemcraft/scenarios';
import { and, eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { ModuleContext } from '#core/http/context.js';
import { newId } from '#core/ids.js';
import { requirementAt } from '#modules/editor/index.js';
import type { RunService } from '#modules/engine/index.js';
import type { TenantDb } from '#modules/identity/index.js';

const { engineRuns, findings, graphVersions, projects } = schema;

// Module 10 §2.8 (KNW-09): G4 coverage and G5 findings on the server. Both are computed from the version's stored
// engine run and the project's current requirement revision; G5 is stored per version on every verified save and
// every requirement change, G4 is computed on read. Counterfactual runs (COST-04, COST-06) are evaluated outside any
// transaction, like every other engine run, and stored as ordinary runs of the project.

const LAMBDA = 'serverless.lambda';

/** Failed throughput and latency checks. */
const misses = (result: ValidResult): number =>
  result.verdict.checks.filter((c) => c.check !== 'budget' && c.status === 'FAIL').length;

/** COST-04's low load: the service stays Healthy in every regime. */
const isLightlyLoaded = (result: ValidResult, nodeId: string): boolean =>
  Object.values(result.regimes).every(({ nodes }) =>
    ['idle', 'healthy'].includes(nodes[nodeId]?.health ?? 'idle'),
  );

/** What the checks read about one version: its document, its verified result and the requirement pointer. */
interface Snapshot {
  doc: ArchitectureDoc;
  result: ValidResult | null;
  requirementRev: number | null;
  requirement: ConfirmedRequirement | null;
}

export interface CheckedVersion {
  coverage: CoverageReport | null;
  findings: Finding[];
}

export function createChecks(ctx: ModuleContext, runs: RunService, log: () => FastifyBaseLogger) {
  const bundles = ctx.bundles.catalog.bundles;
  const subset: KnowledgeSubset = knowledgeSubset(ctx.bundles.knowledge.knowledge);
  const dynamoDefaults = bundles.catalog.variants.find((v) => v.id === 'nosql.dynamodb')?.defaults;

  /** G4 and G5 read the confirmed requirement; an unconfirmed draft requirement adds no traits or rules. */
  const policyOf = (requirement: ConfirmedRequirement | null): PolicyContext =>
    policyFor(requirement?.confirmed ? requirement : null, [], subset);

  async function snapshot(tx: Executor, projectId: string, versionId: string): Promise<Snapshot> {
    const [version] = await tx
      .select({ doc: graphVersions.doc, inputHash: graphVersions.inputHash })
      .from(graphVersions)
      .where(and(eq(graphVersions.id, versionId), eq(graphVersions.projectId, projectId)));
    if (!version) throw new AppError('E_NOT_FOUND', 'No such version.');
    const [project] = await tx
      .select({ rev: projects.requirementRev })
      .from(projects)
      .where(eq(projects.id, projectId));
    const requirementRev = project?.rev ?? null;
    const requirement = await requirementAt(tx, projectId, requirementRev);
    let result: ValidResult | null = null;
    if (version.inputHash) {
      const [run] = await tx
        .select({ result: engineRuns.result })
        .from(engineRuns)
        .where(
          and(eq(engineRuns.projectId, projectId), eq(engineRuns.inputHash, version.inputHash)),
        );
      result = run ? (run.result as ValidResult) : null;
    }
    return {
      doc: architectureDocSchema.parse(version.doc),
      result,
      requirementRev,
      requirement,
    };
  }

  const coverageOf = (s: Snapshot & { result: ValidResult }): CoverageReport | null =>
    s.requirement
      ? coverage(
          s.requirement.spec,
          s.doc,
          s.result,
          subset,
          policyFor(s.requirement, [], subset),
          bundles,
        )
      : null;

  /** Steady load is read from the design's own workload, so a requirement-only edit never needs a new run. */
  const isSteady = (doc: ArchitectureDoc) =>
    (doc.workload.peak?.multiplier ?? 1) < TRAIT_THRESHOLDS.steadyMultiplier;

  /**
   * The COST-04 and COST-06 break-evens (module 10 §2.8): each lightly loaded service is priced again as a
   * Lambda function, and each on-demand DynamoDB table under steady load with provisioned capacity. The changed copy's
   * run is stored like any other, so the finding cites it.
   */
  async function counterfactuals(
    tenant: TenantDb,
    projectId: string,
    doc: ArchitectureDoc,
    result: ValidResult,
    policy: PolicyContext,
  ): Promise<Counterfactual[]> {
    if (result.cost.status !== 'AVAILABLE') return [];
    const current = result.cost.byNode;
    const out: Counterfactual[] = [];
    for (const node of doc.nodes) {
      const currentMicroUsd = current[node.id];
      if (node.type !== 'compute' || currentMicroUsd === undefined) continue;
      if (!isLightlyLoaded(result, node.id)) continue;
      const guard = swapGuard(doc, node.id, LAMBDA, policy, bundles);
      if (!guard || guard.blocker) continue;
      const alternative = applyMove(doc, swapMove({ nodeId: node.id, target: LAMBDA }, policy));
      if (isMoveError(alternative)) continue;
      const outcome = await runs.run(tenant, projectId, { doc: alternative });
      // A cheaper function that misses a target the service meets is no saving.
      if (outcome.kind !== 'ok' || misses(outcome.result) > misses(result)) continue;
      const cost = outcome.result.cost;
      out.push({
        ruleId: 'COST-04',
        nodeId: node.id,
        change: 'swap_to_lambda',
        currentMicroUsd,
        alternativeMicroUsd: cost.status === 'AVAILABLE' ? (cost.byNode[node.id] ?? null) : null,
        alternativeRunId: outcome.run.runId,
      });
    }
    for (const node of isSteady(doc) ? doc.nodes : []) {
      if (node.variant !== 'nosql.dynamodb') continue;
      const mode = node.config['capacityMode'] ?? dynamoDefaults?.['capacityMode'];
      const currentMicroUsd = current[node.id];
      if (mode !== 'onDemand' || currentMicroUsd === undefined) continue;
      const alternative: ArchitectureDoc = {
        ...doc,
        nodes: doc.nodes.map((n) =>
          n.id === node.id ? { ...n, config: { ...n.config, capacityMode: 'provisioned' } } : n,
        ),
      };
      const outcome = await runs.run(tenant, projectId, { doc: alternative });
      if (outcome.kind !== 'ok') continue;
      const cost = outcome.result.cost;
      out.push({
        ruleId: 'COST-06',
        nodeId: node.id,
        change: 'dynamo_capacity_mode',
        currentMicroUsd,
        alternativeMicroUsd: cost.status === 'AVAILABLE' ? (cost.byNode[node.id] ?? null) : null,
        alternativeRunId: outcome.run.runId,
      });
    }
    return out;
  }

  /** Replaces the version's checklist findings; reviewer findings (module 13) are never touched. */
  async function store(
    tx: Executor,
    projectId: string,
    versionId: string,
    computed: readonly ComputedFinding[],
  ): Promise<Finding[]> {
    await tx
      .delete(findings)
      .where(and(eq(findings.versionId, versionId), eq(findings.source, 'checklist')));
    const rows = computed.map((f) => ({
      id: newId('fnd'),
      projectId,
      versionId,
      proposalId: null,
      jobId: null,
      source: f.source,
      item: f.item,
      severity: f.severity,
      nodeIds: f.nodeIds,
      payload: f,
      status: 'open',
    }));
    if (rows.length > 0) await tx.insert(findings).values(rows);
    return rows.map((row, i) => ({
      ...computed[i]!,
      findingId: row.id,
      status: 'open' as const,
      target: { kind: 'version' as const, versionId },
    }));
  }

  /**
   * Recomputes and stores G5 for a version, and returns it with G4. Null when the version is not verified, or when
   * the requirement changed meanwhile: the refresh that change triggers stores the newer findings. With
   * `onlyIfFindings` (a read filling a missing checklist) a clean result is returned without writing.
   */
  async function refresh(
    tenant: TenantDb,
    projectId: string,
    versionId: string,
    options: { onlyIfFindings?: boolean } = {},
  ): Promise<CheckedVersion | null> {
    const s = await tenant((tx) => snapshot(tx, projectId, versionId));
    if (!s.result) return null;
    const verified = { ...s, result: s.result };
    const policy = policyOf(s.requirement);
    const extra = await counterfactuals(tenant, projectId, s.doc, s.result, policy);
    const computed = checklist(s.doc, s.result, policy, subset, bundles, extra);
    if (options.onlyIfFindings && computed.length === 0) {
      return { coverage: coverageOf(verified), findings: [] };
    }
    return tenant(async (tx) => {
      const [project] = await tx
        .select({ rev: projects.requirementRev })
        .from(projects)
        .where(eq(projects.id, projectId))
        .for('update');
      if (!project || project.rev !== s.requirementRev) return null;
      const stored = await store(tx, projectId, versionId, computed);
      return { coverage: coverageOf(verified), findings: stored };
    });
  }

  return {
    subset,
    policyOf,
    refresh,

    /** After a verified version commits (save, import, new project, applied proposal). Never fails the save. */
    async afterVerified(tenant: TenantDb, projectId: string, versionId: string): Promise<void> {
      try {
        await refresh(tenant, projectId, versionId);
      } catch (error) {
        log().warn(
          { err: error, projectId, versionId },
          'policy checks for a saved version failed; they are recomputed when its findings are read',
        );
      }
    },

    /** G4 for a version against the project's current requirement; null without one or when not verified. */
    async coverage(tx: Executor, projectId: string, versionId: string) {
      const s = await snapshot(tx, projectId, versionId);
      return s.result ? coverageOf({ ...s, result: s.result }) : null;
    },

    /** A stored finding row as the API returns it (CONTRACTS §3.7). */
    toFinding(row: typeof findings.$inferSelect, target: Finding['target']): Finding | null {
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      const parsed = computedFindingSchema.safeParse({
        source: row.source,
        item: row.item,
        severity: row.severity,
        nodeIds: row.nodeIds,
        message: payload['message'] ?? '',
        ...(payload['fixMoveId'] === undefined ? {} : { fixMoveId: payload['fixMoveId'] }),
      });
      if (!parsed.success) return null;
      const status = row.status === 'dismissed' || row.status === 'fixed' ? row.status : 'open';
      return { ...parsed.data, findingId: row.id, status, target };
    },

    compare: (a: Finding, b: Finding) =>
      compareFindings(a, b) || (a.findingId < b.findingId ? -1 : 1),
  };
}

export type Checks = ReturnType<typeof createChecks>;
