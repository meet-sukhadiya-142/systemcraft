import {
  Activity,
  Archive,
  Boxes,
  Cog,
  Database,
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
};

export const familyIcon = (family: string): LucideIcon => ICONS[family] ?? Boxes;

/** Short, readable node IDs for new nodes (the I1 sample uses the same style: gw, lb, app, db). */
const SLUGS: Record<string, string> = {
  apiGateway: 'gw',
  loadBalancer: 'lb',
  compute: 'app',
  serverless: 'fn',
  rdbms: 'db',
  nosql: 'table',
  objectStorage: 'bucket',
  pubsub: 'topic',
  realtime: 'ws',
};
export const familySlug = (family: string): string => SLUGS[family] ?? family;
