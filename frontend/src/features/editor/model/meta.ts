import {
  Activity,
  Archive,
  Boxes,
  Cog,
  Database,
  Files,
  Globe,
  ListOrdered,
  MemoryStick,
  MonitorSmartphone,
  Radio,
  RadioTower,
  Search,
  Server,
  ShieldCheck,
  Signpost,
  Split,
  Table2,
  Waves,
  Waypoints,
  Zap,
  type LucideIcon,
  Warehouse,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  client: MonitorSmartphone,
  cdn: Globe,
  loadBalancer: Split,
  apiGateway: Waypoints,
  waf: ShieldCheck,
  dns: Signpost,
  compute: Server,
  serverless: Zap,
  worker: Cog,
  realtime: RadioTower,
  streamProcessor: Activity,
  cache: MemoryStick,
  rdbms: Database,
  search: Search,
  nosql: Table2,
  stream: Waves,
  queue: ListOrdered,
  pubsub: Radio,
  objectStorage: Archive,
  warehouse: Warehouse,
  source: Files,
};

export const familyIcon = (family: string): LucideIcon => ICONS[family] ?? Boxes;

/**
 * A recognisable colour per kind of component. The hues avoid the health colours (green, amber, red),
 * so a family colour is never read as a status. Tokens live in `styles/index.css`.
 */
const TONES: Record<string, string> = {
  client: 'slate',
  cdn: 'ingress',
  loadBalancer: 'ingress',
  apiGateway: 'ingress',
  waf: 'ingress',
  dns: 'ingress',
  compute: 'compute',
  serverless: 'compute',
  worker: 'compute',
  realtime: 'compute',
  streamProcessor: 'compute',
  cache: 'cache',
  rdbms: 'data',
  search: 'data',
  nosql: 'data',
  warehouse: 'data',
  stream: 'messaging',
  queue: 'messaging',
  pubsub: 'messaging',
  objectStorage: 'slate',
  source: 'slate',
};

/** The CSS colour for a family, for use in inline styles. */
export const familyColor = (family: string): string => `var(--fam-${TONES[family] ?? 'slate'})`;

/** Inline style for a family's icon chip: tinted background and border, coloured icon. */
export const familyChipStyle = (family: string) => {
  const c = familyColor(family);
  return {
    color: c,
    background: `color-mix(in srgb, ${c} 14%, transparent)`,
    borderColor: `color-mix(in srgb, ${c} 32%, transparent)`,
  };
};

/** Short, readable node IDs for new nodes (the I1 sample uses the same style: gw, lb, app, db). */
const SLUGS: Record<string, string> = {
  apiGateway: 'gw',
  loadBalancer: 'lb',
  compute: 'app',
  serverless: 'fn',
  rdbms: 'db',
  nosql: 'table',
  objectStorage: 'bucket',
  warehouse: 'warehouse',
  source: 'files',
  pubsub: 'topic',
  realtime: 'ws',
};
export const familySlug = (family: string): string => SLUGS[family] ?? family;
