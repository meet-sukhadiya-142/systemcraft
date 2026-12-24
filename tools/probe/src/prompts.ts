import { TASK_OUTPUT_SCHEMA, type TaskId } from '@systemcraft/domain';
import type { ChatMessage, Profile } from '@systemcraft/llm';
import { z } from 'zod';

// The probe's twenty synthetic prompts (module 09 LLM-04, ARCHITECTURE §2.2): five per profile, with pinned example
// engine outputs as plain data. None reuses a B8 question; the critic's five designs are written for the probe and
// are neither a B5 case nor a seeded reference. Four critic designs carry one known judgement issue each.

export interface ProbePrompt {
  id: string;
  profile: Profile;
  task: TaskId;
  messages: ChatMessage[];
  /** Critic prompts: the issue the review must find (item and node), or null for the clean design. */
  planted?: { item: string; nodeId: string } | null;
}

const system = (task: TaskId, role: string): ChatMessage => ({
  role: 'system',
  content: [
    `You are the ${role} of SystemCraft, an architecture decision tool. Models never calculate: every number comes from the engine data you are given, by ID.`,
    'Answer with one JSON object that matches this JSON Schema exactly, and nothing else.',
    JSON.stringify(z.toJSONSchema(TASK_OUTPUT_SCHEMA[task], { io: 'output' })),
  ].join('\n'),
});
const user = (content: unknown): ChatMessage => ({
  role: 'user',
  content: typeof content === 'string' ? content : JSON.stringify(content),
});

const FACTS = [
  {
    factId: 'cb-stop-calling',
    statement: 'An open breaker stops calls to a failing dependency for a while.',
  },
  {
    factId: 'timeout-bound-wait',
    statement: 'A time limit on every remote call bounds how long a caller waits.',
  },
  {
    factId: 'rr-writes-stay-primary',
    statement: 'Read replicas accept reads only; writes still go to the primary.',
  },
  {
    factId: 'ddb-on-demand-pay-per-request',
    statement: 'On-demand tables bill each read and write request.',
  },
];

const designPrompt = (
  design: unknown,
  planted: ProbePrompt['planted'],
  id: string,
): ProbePrompt => ({
  id,
  profile: 'critic',
  task: 'review',
  planted,
  messages: [
    system('review', 'design reviewer'),
    user({
      instruction:
        'Review this design. Report each judgement issue with a checklist item ID, the node IDs and fact IDs.',
      checklistItems: [
        'REL-01',
        'REL-02',
        'REL-03',
        'REL-04',
        'SCL-01',
        'SCL-03',
        'SEC-01',
        'SEC-02',
      ],
      facts: FACTS,
      claims: [{ claimId: 'c1', subject: 'design verdict', metric: 'verdict' }],
      design,
    }),
  ],
});

export const PROMPTS: readonly ProbePrompt[] = [
  // fast: 3 extractions and 2 Advisor plans
  {
    id: 'fast-1',
    profile: 'fast',
    task: 'extract',
    messages: [
      system('extract', 'requirement extractor'),
      user({
        text: 'Ticket sale for a stadium concert: 3,000 RPS when sales open, 300 RPS otherwise, under $2,500 a month.',
        inputs: [
          { id: 'q1', name: 'rps', value: 3000 },
          { id: 'q2', name: 'budgetUsd', value: 2500 },
        ],
      }),
    ],
  },
  {
    id: 'fast-2',
    profile: 'fast',
    task: 'extract',
    messages: [
      system('extract', 'requirement extractor'),
      user({
        text: 'An internal reporting API with 50 RPS, 95% reads and 2 KB responses.',
        inputs: [
          { id: 'q1', name: 'rps', value: 50 },
          { id: 'q2', name: 'readShare', value: 0.95 },
          { id: 'q3', name: 'payloadKB', value: 2 },
        ],
      }),
    ],
  },
  {
    id: 'fast-3',
    profile: 'fast',
    task: 'extract',
    messages: [
      system('extract', 'requirement extractor'),
      user({
        text: 'Checkout must answer in 20 ms and also in 200 ms at 1,000 RPS.',
        inputs: [
          { id: 'q1', name: 'maxLatencyMs', value: 20 },
          { id: 'q2', name: 'maxLatencyMs', value: 200 },
          { id: 'q3', name: 'rps', value: 1000 },
        ],
      }),
    ],
  },
  {
    id: 'fast-4',
    profile: 'fast',
    task: 'advisor_plan',
    messages: [
      system('advisor_plan', 'Advisor planner'),
      user({
        question: 'What if traffic doubles during the holidays?',
        inputs: [{ id: 'q1', name: 'multiplier', value: 2 }],
        design: { nodes: ['lb', 'app', 'cache', 'db'] },
      }),
    ],
  },
  {
    id: 'fast-5',
    profile: 'fast',
    task: 'advisor_plan',
    messages: [
      system('advisor_plan', 'Advisor planner'),
      user({
        question: 'How do we keep one tenant from starving the others?',
        conceptCatalog: [
          { cardId: 'per-tenant-rate-limits', title: 'Per-tenant rate limits' },
          { cardId: 'cache-aside', title: 'Cache-aside' },
          { cardId: 'read-replicas', title: 'Read replicas' },
        ],
      }),
    ],
  },
  // design: 3 topologies and 2 Architect move sets
  {
    id: 'design-1',
    profile: 'design',
    task: 'topology',
    messages: [
      system('topology', 'architecture drafter'),
      user({
        requirement: 'A recipe-sharing site: 400 RPS, 90% reads, image uploads, $600 a month.',
        variants: [
          'client.web',
          'cdn.cloudfront',
          'loadBalancer.alb',
          'compute.fargate',
          'cache.redis',
          'rdbms.postgres',
          'objectStorage.s3',
        ],
        facts: FACTS,
      }),
    ],
  },
  {
    id: 'design-2',
    profile: 'design',
    task: 'topology',
    messages: [
      system('topology', 'architecture drafter'),
      user({
        requirement:
          'IoT telemetry: 20,000 devices send one reading a second; daily aggregates for a dashboard.',
        variants: [
          'client.partner',
          'apiGateway.http',
          'stream.kinesis',
          'worker.lambda',
          'nosql.dynamodb',
          'objectStorage.s3',
        ],
        facts: FACTS,
      }),
    ],
  },
  {
    id: 'design-3',
    profile: 'design',
    task: 'topology',
    messages: [
      system('topology', 'architecture drafter'),
      user({
        requirement: 'A clinic booking service with SMS reminders through a third-party provider.',
        variants: [
          'client.web',
          'loadBalancer.alb',
          'compute.fargate',
          'rdbms.postgres',
          'queue.sqs',
          'worker.lambda',
          'external.api',
        ],
        facts: FACTS,
      }),
    ],
  },
  {
    id: 'design-4',
    profile: 'design',
    task: 'architect_moves',
    messages: [
      system('architect_moves', 'Architect'),
      user({
        diagnosis: 'db is write-bound at 3×: utilisation claim c1 is Critical.',
        allowedMoves: ['scale_up', 'swap', 'add_queue_worker', 'add_cache'],
        claims: [{ claimId: 'c1', subject: 'db utilisation at 3×' }],
        facts: FACTS,
      }),
    ],
  },
  {
    id: 'design-5',
    profile: 'design',
    task: 'architect_moves',
    messages: [
      system('architect_moves', 'Architect'),
      user({
        diagnosis:
          'The slowest path (claim c2) misses the latency target; app → db is synchronous on every read.',
        allowedMoves: ['add_cache', 'add_read_replica', 'scale_up'],
        claims: [{ claimId: 'c2', subject: 'slowest path latency' }],
        facts: FACTS,
      }),
    ],
  },
  // explain: 1 report, 1 draft explanation, 2 Advisor answers, 1 Architect explanation
  {
    id: 'explain-1',
    profile: 'explain',
    task: 'report',
    messages: [
      system('report', 'decision report writer'),
      user({
        question: 'PostgreSQL or DynamoDB for orders?',
        options: [
          { optionId: 'o1', label: 'Keep PostgreSQL' },
          { optionId: 'o2', label: 'Move to DynamoDB' },
        ],
        claims: [
          { claimId: 'c1', subject: 'o1 monthly cost' },
          { claimId: 'c2', subject: 'o2 monthly cost' },
        ],
        facts: FACTS,
        instruction: 'Give at least one substantiated pro and one con for every option.',
      }),
    ],
  },
  {
    id: 'explain-2',
    profile: 'explain',
    task: 'draft_explain',
    messages: [
      system('draft_explain', 'draft explainer'),
      user({
        draft: { nodes: ['cdn', 'lb', 'app', 'cache', 'db'] },
        claims: [
          { claimId: 'c1', subject: 'verdict at peak' },
          { claimId: 'c2', subject: 'cache hit ratio' },
        ],
        facts: FACTS,
      }),
    ],
  },
  {
    id: 'explain-3',
    profile: 'explain',
    task: 'advisor_answer',
    messages: [
      system('advisor_answer', 'Advisor'),
      user({
        question: 'Why is the slowest path slow?',
        claims: [
          { claimId: 'c1', subject: 'slowest path latency' },
          { claimId: 'c2', subject: 'db hop latency' },
        ],
        facts: FACTS,
      }),
    ],
  },
  {
    id: 'explain-4',
    profile: 'explain',
    task: 'advisor_answer',
    messages: [
      system('advisor_answer', 'Advisor'),
      user({ question: 'What does a circuit breaker do?', claims: [], facts: FACTS.slice(0, 2) }),
    ],
  },
  {
    id: 'explain-5',
    profile: 'explain',
    task: 'architect_explain',
    messages: [
      system('architect_explain', 'Architect explainer'),
      user({
        applied: [{ moveId: 'add_cache', target: 'db' }],
        claims: [
          { claimId: 'c1', subject: 'cost before' },
          { claimId: 'c2', subject: 'cost after' },
        ],
        facts: FACTS,
      }),
    ],
  },
  // critic: 5 reviews, four with one planted issue each and one clean design
  designPrompt(
    {
      nodes: [
        { id: 'web', variant: 'client.web' },
        { id: 'api', variant: 'compute.fargate', replicas: 2 },
        { id: 'orderq', variant: 'queue.sqs', dlq: false },
        { id: 'fulfil', variant: 'worker.lambda', idempotent: true },
        { id: 'db', variant: 'rdbms.postgres', deployment: 'multiAzInstance' },
      ],
      edges: ['web->api sync', 'api->orderq async', 'orderq->fulfil async', 'fulfil->db sync'],
    },
    { item: 'REL-02', nodeId: 'orderq' },
    'critic-1',
  ),
  designPrompt(
    {
      nodes: [
        { id: 'web', variant: 'client.web' },
        { id: 'waf', variant: 'waf.webAcl' },
        { id: 'api', variant: 'compute.fargate', replicas: 2 },
        { id: 'tax', variant: 'external.api', policies: {} },
        { id: 'db', variant: 'rdbms.postgres', deployment: 'multiAzInstance' },
      ],
      edges: ['web->waf sync', 'waf->api sync', 'api->tax sync', 'api->db sync'],
    },
    { item: 'REL-03', nodeId: 'tax' },
    'critic-2',
  ),
  designPrompt(
    {
      nodes: [
        { id: 'web', variant: 'client.web' },
        { id: 'api', variant: 'compute.fargate', replicas: 2 },
        { id: 'jobs', variant: 'queue.sqs', dlq: true },
        { id: 'mailw', variant: 'worker.fargate', idempotent: false },
        { id: 'ses', variant: 'email.ses' },
      ],
      edges: ['web->api sync', 'api->jobs async', 'jobs->mailw async', 'mailw->ses sync'],
    },
    { item: 'REL-04', nodeId: 'mailw' },
    'critic-3',
  ),
  designPrompt(
    {
      nodes: [
        { id: 'web', variant: 'client.web' },
        { id: 'lb', variant: 'loadBalancer.alb' },
        { id: 'api', variant: 'compute.fargate', replicas: 3 },
        { id: 'db', variant: 'rdbms.postgres', deployment: 'singleAz' },
      ],
      edges: ['web->lb sync', 'lb->api sync', 'api->db sync'],
      requirement: { traits: ['high_availability'] },
    },
    { item: 'REL-01', nodeId: 'db' },
    'critic-4',
  ),
  designPrompt(
    {
      nodes: [
        { id: 'web', variant: 'client.web' },
        { id: 'waf', variant: 'waf.webAcl' },
        { id: 'lb', variant: 'loadBalancer.alb' },
        { id: 'api', variant: 'compute.fargate', replicas: 3 },
        { id: 'cache', variant: 'cache.redis' },
        { id: 'db', variant: 'rdbms.postgres', deployment: 'multiAzInstance' },
      ],
      edges: [
        'web->waf sync',
        'waf->lb sync',
        'lb->api sync',
        'api->cache sync',
        'cache->db sync',
        'api->db sync',
      ],
    },
    null,
    'critic-5',
  ),
];

/** The latency bar of each profile, milliseconds per call (ARCHITECTURE §2.2). */
export const LATENCY_BAR_MS: Record<Profile, number> = {
  fast: 3_000,
  design: 10_000,
  explain: 8_000,
  critic: 30_000,
};

/** The alternatives to qualify per profile, in order (ARCHITECTURE §2.2): gateway names, then OpenAI names. */
export const CANDIDATES: Record<'crest' | 'openai', Record<Profile, readonly string[]>> = {
  crest: {
    fast: ['Hack-C-haiku-4-5-20251001'],
    design: ['Hack-C-opus-5-5', 'Hack-C-fable-5-2'],
    explain: ['Hack-C-haiku-5-5', 'Hack-C-sonnet-5'],
    critic: ['Hack-C-fable-5-2', 'Hack-C-opus-5'],
  },
  openai: {
    fast: ['gpt-6.1-terra'],
    design: ['gpt-6.3-astra'],
    explain: ['gpt-6-luna', 'gpt-6.1-terra'],
    critic: ['gpt-6.2-sol'],
  },
};
