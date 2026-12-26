// AID-FR-20: the design rules (G5) in plain words, for people who do not know their IDs. Module 10 owns the rules and
// their own wording, with the measured values; the Messages tab shows that.

export interface RuleWords {
  title: string;
  /** What is wrong, given the names of the components it is about. */
  problem: (names: string) => string;
  why: string;
  todo: string;
}

const rule = (
  title: string,
  problem: (names: string) => string,
  why: string,
  todo: string,
): RuleWords => ({ title, problem, why, todo });

export const RULE_WORDS: Readonly<Record<string, RuleWords>> = {
  'REL-01': rule(
    'No standby',
    (n) => `Only one copy or one availability zone: ${n}.`,
    'If that zone or copy fails, everything that needs it stops until it is back.',
    'Run it across two zones, or add a replica.',
  ),
  'REL-02': rule(
    'Failed messages are not kept',
    (n) => `No dead-letter queue: ${n}.`,
    'A message that keeps failing is lost, or blocks the ones behind it.',
    'Add a dead-letter queue.',
  ),
  'REL-03': rule(
    'Outside call without protection',
    (n) =>
      `A user waits for an outside service without a timeout, retries and a circuit breaker: ${n}.`,
    'When that company is slow or down, your own service hangs with it.',
    'Add the three protections, or make the call in the background.',
  ),
  'REL-04': rule(
    'Not safe to repeat',
    (n) => `Background work may run twice: ${n}.`,
    'Queues can deliver a message again, so the same work could be done twice.',
    'Make the worker ignore work it has already done.',
  ),
  'REL-05': rule(
    'One availability zone',
    () => 'The project runs in one availability zone, but high availability is required.',
    'If that zone fails, the whole system is down.',
    'Use two or more availability zones.',
  ),
  'REL-06': rule(
    'Only one instance',
    (n) => `Fewer than two instances: ${n}.`,
    'If that instance fails, nothing takes over.',
    'Run at least two instances.',
  ),
  'SCL-01': rule(
    'Many reads and no cache',
    (n) => `Most of the traffic is reads, and all of them reach the database: ${n}.`,
    'The database does the same work again and again, and reaches its limit sooner.',
    'Consider a cache in front of it, if the same data is read often and may be slightly old.',
  ),
  'SCL-02': rule(
    'Peaks hit the database directly',
    (n) => `Writes at the peak go straight to the database: ${n}.`,
    'A sudden rush can overload it while users wait.',
    'Put a queue in front of writes that do not have to finish at once.',
  ),
  'SCL-03': rule(
    'Too many database connections',
    (n) => `Functions connect to the database without a proxy: ${n}.`,
    'Each function opens its own connections, and the database can run out of them.',
    'Put RDS Proxy between them.',
  ),
  'SCL-04': rule(
    'One key takes most of the load',
    (n) => `A single key is over its limit: ${n}.`,
    'Requests for that key are refused, however large the table is.',
    'Split the busy key into several.',
  ),
  'SCL-05': rule(
    'No room left to scale',
    (n) => `Autoscaling is already at its maximum: ${n}.`,
    'More traffic would not get more capacity.',
    'Raise the maximum, or use a larger size.',
  ),
  'SCL-06': rule(
    'Traffic is not spread',
    (n) => `Several instances without a load balancer, or a load balancer with one target: ${n}.`,
    'The extra instances or the load balancer do not help.',
    'Add a load balancer, or more targets.',
  ),
  'SCL-07': rule(
    'Function limit exceeded',
    (n) => `More functions run at once than the account allows: ${n}.`,
    'Calls over the limit are refused.',
    'Ask AWS for a higher limit, or use containers.',
  ),
  'SCL-08': rule(
    'Database out of connections',
    (n) => `More connections than the database accepts: ${n}.`,
    'New requests cannot reach it.',
    'Use RDS Proxy, or fewer connections for each service.',
  ),
  'PERF-01': rule(
    'Users wait on a long chain',
    (n) => `Many calls happen one after another, or one is very slow: ${n}.`,
    'Every step adds waiting time, and any of them can fail the request.',
    'Do part of the work in the background, or join services.',
  ),
  'PERF-02': rule(
    'Little room to spare',
    (n) => `Busy at normal traffic: ${n}.`,
    'A small rise in traffic can overload it.',
    'Give it a larger size or more instances.',
  ),
  'COST-01': rule(
    'Budget',
    () => 'The monthly cost is over your budget, or very close to it.',
    'A small change in traffic or size can break the budget.',
    'Let the AI Architect look for a cheaper design.',
  ),
  'COST-02': rule(
    'Larger than needed',
    (n) => `Mostly idle, even at the peak: ${n}.`,
    'You pay for capacity that is not used.',
    'Use a smaller size, if the room is not kept on purpose.',
  ),
  'COST-03': rule(
    'A cheaper processor exists',
    (n) => `Could run on Graviton (arm64): ${n}.`,
    'It usually costs less for the same work.',
    'Switch, if your software runs on arm64.',
  ),
  'COST-04': rule(
    'Functions could cost less',
    (n) => `The load is low enough for Lambda to be cheaper: ${n}.`,
    'Servers cost the same when nobody uses them.',
    'Compare it with Lambda.',
  ),
  'COST-05': rule(
    'Paying for unused gateway features',
    (n) => `A REST API that uses none of its extra features: ${n}.`,
    'An HTTP API does the same for less.',
    'Switch to an HTTP API.',
  ),
  'COST-06': rule(
    'Steady load on pay-per-request',
    (n) => `Booking capacity would be cheaper: ${n}.`,
    'Pay-per-request costs more when traffic is steady.',
    'Switch to provisioned capacity.',
  ),
  'COST-07': rule(
    'AWS traffic through NAT',
    (n) => `Traffic to AWS services goes through a NAT gateway: ${n}.`,
    'You pay for data that could stay inside your network.',
    'Add VPC endpoints.',
  ),
  'COST-08': rule(
    'The gateway may not be needed',
    (n) => `It charges for every request, and a load balancer could take its place: ${n}.`,
    'At high traffic the gateway can be the largest part of the bill.',
    'Compare the design without it.',
  ),
  'SEC-01': rule(
    'Public entry is not protected',
    (n) => `No firewall or rate limit between: ${n}.`,
    'Anyone can flood or attack the service directly.',
    'Add a web application firewall (WAF) or a rate limiter at the entry.',
  ),
  'SEC-02': rule(
    'Users reach the database directly',
    (n) => `A client talks to a database: ${n}.`,
    'Anyone with access to the client could read or change your data.',
    'Put a service between them.',
  ),
  'DATA-01': rule(
    'Payment data may be out of date',
    (n) => `Important data is read without a guarantee that it is current: ${n}.`,
    'Two buyers could both be told that their order or payment went through.',
    'Use strong reads, conditional writes or transactions.',
  ),
  'DATA-02': rule(
    'Writes are not stored safely',
    (n) => `Writes never reach durable storage: ${n}.`,
    'The data is gone when a component restarts.',
    'Add a durable store.',
  ),
  'TEN-01': rule(
    'No limit for each customer',
    (n) => `Customers share capacity without a limit of their own${n ? `: ${n}` : ''}.`,
    'One busy customer can slow down all the others.',
    'Add usage plans, or a limiter for each customer.',
  ),
  'TEN-02': rule(
    'Customer data is not separated',
    (n) => `Shared by customers without a tenant key: ${n}.`,
    'A mistake in a query could show one customer the data of another.',
    'Set the tenant key.',
  ),
  'OPS-01': rule(
    'No monitoring',
    (n) => `Nothing records how it behaves: ${n}.`,
    'You learn about problems from your users.',
    'Add logs, metrics and tracing.',
  ),
};
