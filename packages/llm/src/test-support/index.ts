import type {
  BudgetLedgerPort,
  IdPrefix,
  LedgerReservation,
  LedgerSettlement,
  LLMResult,
  LlmCachePort,
  LlmSpanPort,
  PromptStorePort,
  TraceSpan,
} from '@systemcraft/domain';
import { BASE32_ALPHABET, BUDGET_LIMIT_MICRO_USD } from '@systemcraft/domain';
import {
  budgetState,
  reservationFits,
  settledStatus,
  spendChangeSettlement,
  type BudgetState,
  type LedgerRowStatus,
} from '../budget.js';

// In-memory doubles of the LLM client's ports (CONTRACTS §8, DEV-3 E3-D1-02) for tests and single-process local tools
// (`pnpm llm:try`). E4 implements the real ones with PostgreSQL (DEV-4 §3.7); the ledger here follows the same reserve
// and settle rules in a single process, so it never stands in for the team's shared gateway ledger.

/** A deterministic, well-formed GD-11 ID: prefix + 16 base32 characters encoding n. */
export function sequentialId(prefix: IdPrefix, n: number): string {
  let rest = n;
  let suffix = '';
  for (let i = 0; i < 16; i += 1) {
    suffix = `${BASE32_ALPHABET.charAt(rest % 32)}${suffix}`;
    rest = Math.floor(rest / 32);
  }
  return `${prefix}_${suffix}`;
}

export type LedgerRow = {
  reservationId: string;
  reservation: LedgerReservation;
  status: LedgerRowStatus;
  costMicroUsd: number | null;
  meta: LedgerSettlement | null;
  clearedReason: string | null;
  /** Event order: when the row was reserved and when it was resolved (settled from evidence). */
  reservedAt: number;
  resolvedAt: number | null;
};

export class InMemoryBudgetLedger implements BudgetLedgerPort {
  readonly rows: LedgerRow[] = [];
  private clock = 0;

  constructor(readonly limitMicroUsd: number = BUDGET_LIMIT_MICRO_USD) {}

  /** Σ settled costs + exceeded rows at the larger of cost and reservation + reserved and unknown reservations. */
  committedMicroUsd(): number {
    return this.rows.reduce((sum, row) => {
      switch (row.status) {
        case 'settled':
          return sum + (row.costMicroUsd ?? 0);
        case 'exceeded':
          return sum + Math.max(row.costMicroUsd ?? 0, row.reservation.microUsd);
        case 'reserved':
        case 'unknown':
          return sum + row.reservation.microUsd;
        case 'released':
          return sum;
      }
    }, 0);
  }

  state(): BudgetState {
    return budgetState(this.committedMicroUsd(), this.limitMicroUsd);
  }

  private row(id: string): LedgerRow {
    const row = this.rows.find((candidate) => candidate.reservationId === id);
    if (row === undefined) throw new Error(`Unknown reservation ${id}`);
    return row;
  }

  // Synchronous body: in one process each reserve is atomic, as the advisory lock makes it in PostgreSQL.
  reserve(r: LedgerReservation): ReturnType<BudgetLedgerPort['reserve']> {
    if (this.rows.some((row) => row.status === 'exceeded' && row.clearedReason === null)) {
      return Promise.resolve({ ok: false, code: 'E_BOUND_EXCEEDED' });
    }
    if (!reservationFits(this.committedMicroUsd(), r.microUsd, r.tag, this.limitMicroUsd)) {
      return Promise.resolve({ ok: false, code: 'E_BUDGET_BLOCKED' });
    }
    const reservationId = sequentialId('led', this.rows.length + 1);
    this.clock += 1;
    this.rows.push({
      reservationId,
      reservation: r,
      status: 'reserved',
      costMicroUsd: null,
      meta: null,
      clearedReason: null,
      reservedAt: this.clock,
      resolvedAt: null,
    });
    return Promise.resolve({ ok: true, reservationId });
  }

  settle(
    reservationId: string,
    costMicroUsd: number | null,
    meta: LedgerSettlement,
  ): Promise<void> {
    const row = this.row(reservationId);
    this.clock += 1;
    row.meta = meta;
    row.costMicroUsd = costMicroUsd;
    const before = row.reservation.keySpendBeforeMicroUsd;
    if (before !== null && meta.proxyCallId === null) {
      // Serialised mode: the key's spend change, never the response's own figures.
      const earlier = this.rows.filter(
        (other) =>
          other.reservation.keyClass === row.reservation.keyClass &&
          other.reservedAt < row.reservedAt &&
          other.status !== 'released',
      );
      const decision = spendChangeSettlement({
        reservedMicroUsd: row.reservation.microUsd,
        spendBefore: { microUsd: before, source: 'key_spend' },
        spendAfter:
          meta.gatewayKeySpendMicroUsd === null
            ? null
            : { microUsd: meta.gatewayKeySpendMicroUsd, source: 'key_spend' },
        earlierRowsResolvedBeforeStart: earlier.every(
          (other) => other.resolvedAt !== null && other.resolvedAt < row.reservedAt,
        ),
      });
      row.status = decision.status;
      row.costMicroUsd = decision.status === 'settled' ? decision.costMicroUsd : costMicroUsd;
    } else {
      row.status = settledStatus(row.reservation.microUsd, costMicroUsd, meta);
    }
    if (row.status === 'settled') row.resolvedAt = this.clock;
    return Promise.resolve();
  }

  release(reservationId: string): Promise<void> {
    this.row(reservationId).status = 'released';
    return Promise.resolve();
  }

  /** E4's reconciliation from the organisers' spend logs (authoritative evidence). */
  resolve(reservationId: string, costMicroUsd: number): void {
    const row = this.row(reservationId);
    this.clock += 1;
    row.status = 'settled';
    row.costMicroUsd = costMicroUsd;
    row.resolvedAt = this.clock;
  }

  /** E4 clears an exceeded row with a reason after a reviewed rates.json change. */
  clear(reservationId: string, reason: string): void {
    this.row(reservationId).clearedReason = reason;
  }
}

export type RecordedSpan = {
  spanId: string;
  open: Parameters<LlmSpanPort['open']>[0];
  status: 'open' | 'ok' | 'error';
  llm: NonNullable<TraceSpan['llm']> | null;
};

export class InMemoryLlmSpans implements LlmSpanPort {
  readonly spans: RecordedSpan[] = [];

  open(span: Parameters<LlmSpanPort['open']>[0]): Promise<{ spanId: string }> {
    const spanId = sequentialId('spn', this.spans.length + 1);
    this.spans.push({ spanId, open: span, status: 'open', llm: null });
    return Promise.resolve({ spanId });
  }

  close(spanId: string, status: 'ok' | 'error', llm: NonNullable<TraceSpan['llm']>): Promise<void> {
    const span = this.spans.find((candidate) => candidate.spanId === spanId);
    if (span === undefined) throw new Error(`Unknown span ${spanId}`);
    span.status = status;
    span.llm = llm;
    return Promise.resolve();
  }
}

export class InMemoryPromptStore implements PromptStorePort {
  readonly records: (Parameters<PromptStorePort['save']>[0] & { promptRef: string })[] = [];

  save(record: Parameters<PromptStorePort['save']>[0]): Promise<string> {
    const promptRef = sequentialId('prm', this.records.length + 1);
    this.records.push({ ...record, promptRef });
    return Promise.resolve(promptRef);
  }
}

export class InMemoryLlmCache implements LlmCachePort {
  readonly entries = new Map<string, Parameters<LlmCachePort['put']>[0]>();

  get(
    projectId: string,
    keyHash: string,
  ): Promise<{ response: unknown; usage: LLMResult<unknown>['usage'] } | null> {
    const entry = this.entries.get(`${projectId}/${keyHash}`);
    return Promise.resolve(
      entry === undefined ? null : { response: entry.response, usage: entry.usage },
    );
  }

  put(entry: Parameters<LlmCachePort['put']>[0]): Promise<void> {
    this.entries.set(`${entry.projectId}/${entry.keyHash}`, entry);
    return Promise.resolve();
  }
}
