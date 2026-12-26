import { type Executor, schema, type Tx } from '@systemcraft/db';
import {
  BUDGET_LIMIT_MICRO_USD,
  BUDGET_THRESHOLDS,
  type BudgetSummary,
  DEMO_RESERVE_MICRO_USD,
  type JobKind,
} from '@systemcraft/domain';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { newId } from '#core/ids.js';

const { budgetLedger, workspaces } = schema;

// Module 08 §2.5 "Ledger: the core path": the ledger is the only source of spend, and every paid attempt
// reserves its upper bound here first. Reservations are serialised by one advisory lock, so two concurrent
// reservations can never jointly exceed L (JOB-NFR-08). Unknown never means zero.

export const LEDGER_LOCK = 42001;
const L = BigInt(BUDGET_LIMIT_MICRO_USD);
const NON_DEMO_CAP = (L * BigInt(Math.round(BUDGET_THRESHOLDS.nonDemoBlock * 100))) / 100n;
const WARN_AT = (L * BigInt(Math.round(BUDGET_THRESHOLDS.warn * 100))) / 100n;

/** The job kind each task belongs to, for `byKind` (the ledger row stores the task, CONTRACTS §9). */
const KIND_OF_TASK: Readonly<Record<string, JobKind>> = {
  extract: 'draft',
  topology: 'draft',
  draft_explain: 'draft',
  advisor_plan: 'advise',
  advisor_answer: 'advise',
  report: 'report',
  architect_moves: 'architect',
  architect_explain: 'architect',
  review: 'review',
};

export interface Reservation {
  jobId: string | null;
  attempt: number | null;
  task: string | null;
  model: string;
  microUsd: number;
  /** `demo` for demo-tagged jobs: they may use the reserve above 85 % of L. */
  tag: string | null;
  /** `workspace`: a workspace's own key (D-44/D-50), recorded but outside the team budget and its caps. */
  keyClass: 'main' | 'demo' | 'workspace';
  workspaceId: string | null;
  spanId?: string | null;
  /** The workspace credential of a `workspace` reservation. */
  credentialId?: string | null;
}

export type ReserveOutcome =
  | { ok: true; reservationId: string }
  | {
      ok: false;
      code: 'E_BUDGET_BLOCKED' | 'E_LEDGER_UNRECONCILED' | 'E_BOUND_EXCEEDED' | 'E_WORKSPACE_QUOTA';
    };

export interface Settlement {
  costSource: 'proxy' | 'usage_rates' | null;
  spanId?: string | null;
}

/** Rows that count against the team budget: everything except spend on a workspace's own key (D-50). */
const teamRows = sql`${budgetLedger.keyClass} <> 'workspace'`;

/** Σ of what counts against L: settled costs, exceeded rows at the larger amount, open reservations. */
const committedSql = sql<string>`COALESCE(SUM(CASE
    WHEN ${budgetLedger.status} = 'settled' THEN ${budgetLedger.costMicroUsd}
    WHEN ${budgetLedger.status} = 'exceeded'
      THEN GREATEST(COALESCE(${budgetLedger.costMicroUsd}, 0), ${budgetLedger.reservedMicroUsd})
    WHEN ${budgetLedger.status} IN ('reserved', 'unknown') THEN ${budgetLedger.reservedMicroUsd}
    ELSE 0 END), 0)`;

export interface Ledger {
  /** Inside the attempt's owning transaction: checks the cap and inserts a `reserved` row. */
  reserve(tx: Tx, reservation: Reservation): Promise<ReserveOutcome>;
  /** By reservation ID, also for a dead attempt's late settlement; `null` cost → `unknown`. */
  settle(db: Executor, id: string, costMicroUsd: number | null, meta: Settlement): Promise<void>;
  /** The attempt was never sent: the reservation stops counting. */
  release(db: Executor, id: string): Promise<void>;
  summary(
    db: Executor,
    options: { workspaceId: string; ratesConfirmed: boolean },
  ): Promise<BudgetSummary>;
  /** A job's LLM cost: the sum of its rows, or null while any row is unresolved. */
  costOfJobs(db: Executor, jobIds: string[]): Promise<Map<string, number | null>>;
  /** Whether the T1 opening row exists (readiness `ledgerOpening`). */
  hasOpening(db: Executor): Promise<boolean>;
}

async function quotaOf(db: Executor, workspaceId: string): Promise<bigint | null> {
  const [row] = await db
    .select({ quota: workspaces.llmQuotaMicroUsd })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  return row?.quota ?? null;
}

export function createLedger(options: { requireOpening: boolean }): Ledger {
  async function hasOpening(db: Executor) {
    const [row] = await db
      .select({ id: budgetLedger.id })
      .from(budgetLedger)
      .where(eq(budgetLedger.tag, 'opening'));
    return Boolean(row);
  }

  return {
    hasOpening,

    async reserve(tx, r) {
      if (!Number.isSafeInteger(r.microUsd) || r.microUsd < 0) {
        throw new RangeError('A reservation is a non-negative integer of micro-USD.');
      }
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${LEDGER_LOCK})`);
      // A workspace's own key is paid by that workspace: no team cap, opening or quota applies, and the
      // reservation still bounds every attempt (PLATFORM §13.5 "Spend").
      if (r.keyClass === 'workspace') {
        const id = newId('led');
        await tx.insert(budgetLedger).values({
          id,
          jobId: r.jobId,
          attempt: r.attempt,
          task: r.task,
          spanId: r.spanId ?? null,
          model: r.model,
          reservedMicroUsd: BigInt(r.microUsd),
          keyClass: 'workspace',
          credentialId: r.credentialId ?? null,
          workspaceId: r.workspaceId,
          status: 'reserved',
          tag: r.tag,
        });
        return { ok: true, reservationId: id };
      }
      if (options.requireOpening && !(await hasOpening(tx))) {
        return { ok: false, code: 'E_LEDGER_UNRECONCILED' };
      }
      const [exceeded] = await tx
        .select({ id: budgetLedger.id })
        .from(budgetLedger)
        .where(
          and(eq(budgetLedger.status, 'exceeded'), isNull(budgetLedger.clearedReason), teamRows),
        )
        .limit(1);
      if (exceeded) return { ok: false, code: 'E_BOUND_EXCEEDED' };

      const [totals] = await tx
        .select({ committed: committedSql })
        .from(budgetLedger)
        .where(teamRows);
      const after = BigInt(totals?.committed ?? '0') + BigInt(r.microUsd);
      if (after > L || (r.tag !== 'demo' && after > NON_DEMO_CAP)) {
        return { ok: false, code: 'E_BUDGET_BLOCKED' };
      }
      // IAM-FR-15: the workspace's soft quota; the global cap above stays the hard limit.
      const quota = r.workspaceId ? await quotaOf(tx, r.workspaceId) : null;
      if (quota !== null && r.workspaceId) {
        const [mine] = await tx
          .select({ committed: committedSql })
          .from(budgetLedger)
          .where(and(eq(budgetLedger.workspaceId, r.workspaceId), teamRows));
        if (BigInt(mine?.committed ?? '0') + BigInt(r.microUsd) > quota) {
          return { ok: false, code: 'E_WORKSPACE_QUOTA' };
        }
      }
      const id = newId('led');
      await tx.insert(budgetLedger).values({
        id,
        jobId: r.jobId,
        attempt: r.attempt,
        task: r.task,
        spanId: r.spanId ?? null,
        model: r.model,
        reservedMicroUsd: BigInt(r.microUsd),
        keyClass: r.keyClass,
        workspaceId: r.workspaceId,
        status: 'reserved',
        tag: r.tag,
      });
      return { ok: true, reservationId: id };
    },

    async settle(db, id, cost, meta) {
      await db
        .update(budgetLedger)
        .set(
          cost === null
            ? { status: 'unknown', ...(meta.spanId ? { spanId: meta.spanId } : {}) }
            : {
                status: 'settled',
                costMicroUsd: BigInt(cost),
                costSource: meta.costSource,
                ...(meta.spanId ? { spanId: meta.spanId } : {}),
              },
        )
        .where(
          and(eq(budgetLedger.id, id), sql`${budgetLedger.status} IN ('reserved', 'unknown')`),
        );
    },

    async release(db, id) {
      await db
        .update(budgetLedger)
        .set({ status: 'released' })
        .where(and(eq(budgetLedger.id, id), eq(budgetLedger.status, 'reserved')));
    },

    async summary(db, { workspaceId, ratesConfirmed }) {
      const [totals] = await db
        .select({
          spent: sql<string>`COALESCE(SUM(CASE
              WHEN ${budgetLedger.status} = 'settled' THEN ${budgetLedger.costMicroUsd}
              WHEN ${budgetLedger.status} = 'exceeded'
                THEN GREATEST(COALESCE(${budgetLedger.costMicroUsd}, 0), ${budgetLedger.reservedMicroUsd})
              ELSE 0 END), 0)`,
          reserved: sql<string>`COALESCE(SUM(CASE WHEN ${budgetLedger.status} IN ('reserved', 'unknown')
              THEN ${budgetLedger.reservedMicroUsd} ELSE 0 END), 0)`,
          unknown: sql<number>`COUNT(*) FILTER (WHERE ${budgetLedger.status} = 'unknown')::int`,
          exceeded: sql<number>`COUNT(*) FILTER (WHERE ${budgetLedger.status} = 'exceeded'
              AND ${budgetLedger.clearedReason} IS NULL)::int`,
          wsSpent: sql<string>`COALESCE(SUM(CASE WHEN ${budgetLedger.workspaceId} = ${workspaceId}
              AND ${budgetLedger.status} IN ('settled', 'exceeded')
              THEN GREATEST(COALESCE(${budgetLedger.costMicroUsd}, 0),
                CASE WHEN ${budgetLedger.status} = 'exceeded' THEN ${budgetLedger.reservedMicroUsd} ELSE 0 END)
              ELSE 0 END), 0)`,
          wsReserved: sql<string>`COALESCE(SUM(CASE WHEN ${budgetLedger.workspaceId} = ${workspaceId}
              AND ${budgetLedger.status} IN ('reserved', 'unknown')
              THEN ${budgetLedger.reservedMicroUsd} ELSE 0 END), 0)`,
        })
        .from(budgetLedger)
        .where(teamRows);
      const [opening] = await db
        .select({
          cost: budgetLedger.costMicroUsd,
          reserved: budgetLedger.reservedMicroUsd,
        })
        .from(budgetLedger)
        .where(eq(budgetLedger.tag, 'opening'));
      const [keySpend] = await db
        .select({ spend: budgetLedger.gatewayKeySpendMicroUsd })
        .from(budgetLedger)
        .where(sql`${budgetLedger.gatewayKeySpendMicroUsd} IS NOT NULL`)
        .orderBy(sql`${budgetLedger.createdAt} DESC`)
        .limit(1);
      const groups = await db
        .select({
          model: budgetLedger.model,
          task: budgetLedger.task,
          calls: sql<number>`COUNT(*)::int`,
          cost: sql<string>`COALESCE(SUM(CASE WHEN ${budgetLedger.status} IN ('settled', 'exceeded')
              THEN ${budgetLedger.costMicroUsd} ELSE 0 END), 0)`,
        })
        .from(budgetLedger)
        .where(and(sql`${budgetLedger.status} <> 'released'`, teamRows))
        .groupBy(budgetLedger.model, budgetLedger.task);

      const spent = BigInt(totals?.spent ?? '0');
      const reserved = BigInt(totals?.reserved ?? '0');
      const committed = spent + reserved;
      const unreconciled = options.requireOpening && !opening;
      const state: BudgetSummary['state'] = unreconciled
        ? 'unreconciled'
        : committed >= L
          ? 'blocked'
          : committed >= NON_DEMO_CAP
            ? 'demo_only'
            : committed >= WARN_AT
              ? 'warn'
              : 'ok';

      const byModel = new Map<string, { calls: number; cost: bigint }>();
      const byKind = new Map<JobKind | 'probe', { calls: number; cost: bigint }>();
      for (const g of groups) {
        const m = byModel.get(g.model) ?? { calls: 0, cost: 0n };
        byModel.set(g.model, { calls: m.calls + g.calls, cost: m.cost + BigInt(g.cost) });
        const kind = (g.task !== null && KIND_OF_TASK[g.task]) || 'probe';
        const k = byKind.get(kind) ?? { calls: 0, cost: 0n };
        byKind.set(kind, { calls: k.calls + g.calls, cost: k.cost + BigInt(g.cost) });
      }
      const openingAmount = opening ? (opening.cost ?? opening.reserved) : null;
      const quota = await quotaOf(db, workspaceId);
      return {
        limitMicroUsd: BUDGET_LIMIT_MICRO_USD,
        spentMicroUsd: Number(spent),
        reservedMicroUsd: Number(reserved),
        unknownUsageCalls: totals?.unknown ?? 0,
        demoReserveMicroUsd: DEMO_RESERVE_MICRO_USD,
        thresholds: { warn: BUDGET_THRESHOLDS.warn, nonDemoBlock: BUDGET_THRESHOLDS.nonDemoBlock },
        state,
        openingMicroUsd: openingAmount === null ? null : Number(openingAmount),
        ratesConfirmed,
        boundExceeded: (totals?.exceeded ?? 0) > 0,
        gatewayKeySpendMicroUsd:
          keySpend?.spend === null || keySpend?.spend === undefined ? null : Number(keySpend.spend),
        byModel: [...byModel].map(([model, v]) => ({
          model,
          calls: v.calls,
          costMicroUsd: Number(v.cost),
        })),
        byKind: [...byKind].map(([kind, v]) => ({
          kind,
          calls: v.calls,
          costMicroUsd: Number(v.cost),
        })),
        workspace: {
          workspaceId,
          spentMicroUsd: Number(BigInt(totals?.wsSpent ?? '0')),
          reservedMicroUsd: Number(BigInt(totals?.wsReserved ?? '0')),
          quotaMicroUsd: quota === null ? null : Number(quota),
        },
      };
    },

    async costOfJobs(db, jobIds) {
      const out = new Map<string, number | null>();
      if (jobIds.length === 0) return out;
      const rows = await db
        .select({
          jobId: budgetLedger.jobId,
          cost: sql<string>`COALESCE(SUM(CASE WHEN ${budgetLedger.status} = 'settled'
              THEN ${budgetLedger.costMicroUsd}
              WHEN ${budgetLedger.status} = 'exceeded' AND ${budgetLedger.costMicroUsd} IS NOT NULL
              THEN ${budgetLedger.costMicroUsd} ELSE 0 END), 0)`,
          unresolved: sql<number>`COUNT(*) FILTER (WHERE ${budgetLedger.status} IN ('reserved', 'unknown')
              OR (${budgetLedger.status} = 'exceeded' AND ${budgetLedger.costMicroUsd} IS NULL))::int`,
        })
        .from(budgetLedger)
        .where(inArray(budgetLedger.jobId, jobIds))
        .groupBy(budgetLedger.jobId);
      for (const id of jobIds) out.set(id, 0);
      for (const row of rows) {
        if (row.jobId) out.set(row.jobId, row.unresolved > 0 ? null : Number(BigInt(row.cost)));
      }
      return out;
    },
  };
}

export interface OpeningEntry {
  microUsd: number;
  status: 'settled' | 'unknown';
  /** The probe report reference (never a secret). */
  source: string;
}

/**
 * Module 08 JOB-FR-17: the one T1 opening row, the probe's spend before the app served traffic. The unique
 * partial index makes a second run a no-op that returns the existing row. An ordinary settled or unknown row,
 * so the sums count it once (finding 25); `key_class = 'probe'` (P-1).
 */
export async function openLedger(
  db: Executor,
  entry: OpeningEntry,
): Promise<{
  created: boolean;
  id: string;
  microUsd: number;
  status: string;
  source: string | null;
}> {
  if (!Number.isSafeInteger(entry.microUsd) || entry.microUsd < 0) {
    throw new RangeError('--micro-usd must be a non-negative integer.');
  }
  const inserted = await db
    .insert(budgetLedger)
    .values({
      id: newId('led'),
      model: 'probe',
      reservedMicroUsd: BigInt(entry.microUsd),
      costMicroUsd: entry.status === 'settled' ? BigInt(entry.microUsd) : null,
      keyClass: 'probe',
      status: entry.status,
      tag: 'opening',
      evidenceRef: entry.source,
    })
    .onConflictDoNothing({ target: budgetLedger.tag, where: sql`${budgetLedger.tag} = 'opening'` })
    .returning();
  const [row] = inserted.length
    ? inserted
    : await db.select().from(budgetLedger).where(eq(budgetLedger.tag, 'opening'));
  if (!row) throw new Error('The opening row could not be read.');
  return {
    created: inserted.length > 0,
    id: row.id,
    microUsd: Number(row.costMicroUsd ?? row.reservedMicroUsd),
    status: row.status,
    source: row.evidenceRef,
  };
}
