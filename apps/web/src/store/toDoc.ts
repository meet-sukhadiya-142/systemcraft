import type {
  ArchitectureDoc,
  Constraints,
  EdgeSpec,
  GroupSpec,
  NodeSpec,
  Settings,
  Workload,
} from '@systemcraft/domain';

// DEV-2 §3: the editor holds the document as ID-keyed maps, so every Immer patch path names an entity ID
// (['nodesById', 'db', 'config', 'replicas']), never an array index. toDoc() converts back to the ArchitectureDoc
// arrays for the worker and the API; order is excluded from inputHash.

export type Position = { x: number; y: number };

export type DocMaps = {
  meta: { schemaVersion: '1.0'; id: string; name: string; groups?: GroupSpec[] };
  nodesById: Record<string, NodeSpec>;
  edgesById: Record<string, EdgeSpec>;
  nodeOrder: string[];
  edgeOrder: string[];
  workload: Workload;
  constraints: Constraints;
  settings: Settings;
  layout: Record<string, Position>;
};

export function fromDoc(doc: ArchitectureDoc): DocMaps {
  const nodesById: Record<string, NodeSpec> = {};
  for (const node of doc.nodes) {
    nodesById[node.id] = node;
  }
  const edgesById: Record<string, EdgeSpec> = {};
  for (const edge of doc.edges) {
    edgesById[edge.id] = edge;
  }
  const meta: DocMaps['meta'] = { schemaVersion: doc.schemaVersion, id: doc.id, name: doc.name };
  if (doc.groups !== undefined) {
    meta.groups = doc.groups;
  }
  return {
    meta,
    nodesById,
    edgesById,
    nodeOrder: doc.nodes.map((node) => node.id),
    edgeOrder: doc.edges.map((edge) => edge.id),
    workload: doc.workload,
    constraints: doc.constraints,
    settings: doc.settings,
    layout: doc.layout,
  };
}

function ordered<T>(byId: Record<string, T>, order: readonly string[]): T[] {
  const out: T[] = [];
  for (const id of order) {
    const item = byId[id];
    if (item !== undefined) {
      out.push(item);
    }
  }
  return out;
}

export function toDoc(maps: DocMaps): ArchitectureDoc {
  const doc: ArchitectureDoc = {
    schemaVersion: maps.meta.schemaVersion,
    id: maps.meta.id,
    name: maps.meta.name,
    nodes: ordered(maps.nodesById, maps.nodeOrder),
    edges: ordered(maps.edgesById, maps.edgeOrder),
    workload: maps.workload,
    constraints: maps.constraints,
    settings: maps.settings,
    layout: maps.layout,
  };
  if (maps.meta.groups !== undefined) {
    doc.groups = maps.meta.groups;
  }
  return doc;
}

/** The empty editor before a project opens; never saved. */
export function emptyDocMaps(): DocMaps {
  return {
    meta: { schemaVersion: '1.0', id: 'doc', name: 'Untitled project' },
    nodesById: {},
    edgesById: {},
    nodeOrder: [],
    edgeOrder: [],
    workload: { rps: 0, readShare: 0, payloadKB: 1 },
    constraints: { monthlyBudgetUsd: 0, maxLatencyMs: 0, feasibilityMode: 'no_critical' },
    settings: {
      provider: 'aws',
      region: 'us-east-1',
      pricingSnapshotId: 'none',
      availabilityZones: 2,
      freeTier: false,
      purchaseOption: 'onDemand',
    },
    layout: {},
  };
}
