import { type ArchitectureDoc, type TopologyProposal } from '@systemcraft/domain';
import { peopleShares } from '@systemcraft/quality';
import { describe, expect, it } from 'vitest';
import { joinedClients, withClientShares } from '../src/proposal/clients.js';
import { seed } from './helpers.js';

// AIA-10 · several kinds of users (evaluation of 2026-12-27): they are not equal parts of the traffic.

const withUsers = (...labels: string[]): ArchitectureDoc => {
  const doc = seed('i1');
  const client = doc.nodes.find((n) => n.type === 'client')!;
  const edge = doc.edges.find((e) => e.source === client.id)!;
  client.label = labels[0]!;
  labels.slice(1).forEach((label, i) => {
    doc.nodes.push({ ...client, id: `u${i}`, label, config: { ...client.config } });
    doc.edges.push({ ...edge, id: `u${i}__in`, source: `u${i}` });
  });
  return doc;
};
const sharesOf = (doc: ArchitectureDoc, text = '') => {
  const graph = withClientShares({ doc, inputOrigins: {} }, peopleShares(text));
  const users = graph.doc.nodes.filter((n) => n.type === 'client');
  return {
    shares: Object.fromEntries(users.map((n) => [n.label, n.config['share']])),
    origins: Object.values(graph.inputOrigins),
  };
};

describe('how much each kind of user sends', () => {
  it('teachers beside students send a small, assumed part', () => {
    expect(sharesOf(withUsers('Students', 'Teachers'))).toEqual({
      shares: { Students: 0.95, Teachers: 0.05 },
      origins: ['assumed', 'assumed'],
    });
  });

  it('what the text says about them comes first', () => {
    const text = '20% of the requests come from teachers.';
    expect(sharesOf(withUsers('Students', 'Teachers'), text)).toEqual({
      shares: { Students: 0.8, Teachers: 0.2 },
      origins: ['draft', 'draft'],
    });
  });

  it.each([[['Web app', 'Mobile app']], [['Operators']], [['Admins', 'Support staff']]])(
    'nothing tells %j apart, so they stay equal',
    (labels) => {
      const { shares, origins } = sharesOf(withUsers(...labels));
      expect(new Set(Object.values(shares))).toEqual(new Set([1]));
      expect(origins).toEqual([]);
    },
  );
});

describe('users who only read beside users who only write', () => {
  const node = (id: string, type: string, variant: string, label: string) =>
    ({ id, type, variant, label, rationale: { patternIds: [], factIds: [] } }) as never;
  const edge = (source: string, target: string, carries: 'reads' | 'writes' | 'both') =>
    ({ source, target, mode: 'sync', carries, purpose: 'Asks' }) as never;
  const parcels = (customers: 'reads' | 'both'): TopologyProposal =>
    ({
      nodes: [
        node('scanner', 'client', 'client.web', 'Hand scanners'),
        node('customer', 'client', 'client.web', 'Customers'),
        node('ingest', 'compute', 'compute.fargate', 'Ingest'),
        node('lookup', 'compute', 'compute.fargate', 'Lookup'),
      ],
      edges: [edge('scanner', 'ingest', 'writes'), edge('customer', 'lookup', customers)],
    }) as unknown as TopologyProposal;

  it('become one client with a connection for each, so no request changes its way', () => {
    const joined = joinedClients(parcels('reads'), { read: true, write: true });
    expect(joined.nodes.map((n) => n.label)).toEqual([
      'Hand scanners and Customers',
      'Ingest',
      'Lookup',
    ]);
    expect(joined.edges.map((e) => [e.source, e.target, e.carries])).toEqual([
      ['scanner', 'ingest', 'writes'],
      ['scanner', 'lookup', 'reads'],
    ]);
  });

  it('are left alone when each sends everything there is', () => {
    const alone = parcels('both');
    alone.edges[0]!.carries = 'both';
    expect(joinedClients(alone, { read: true, write: true })).toBe(alone);
    const one = parcels('reads');
    one.nodes = one.nodes.filter((n) => n.id !== 'customer');
    one.edges = one.edges.filter((e) => e.source !== 'customer');
    // One client that sends no reads is a mistake to send back, not two clients.
    expect(joinedClients(one, { read: true, write: true })).toBe(one);
  });
});
