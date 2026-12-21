import {
  Box,
  Boxes,
  Cloud,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Inbox,
  Layers,
  Monitor,
  Server,
  Split,
  Waypoints,
  Zap,
  type LucideIcon,
} from 'lucide-react';

const FAMILY_ICONS: Record<string, LucideIcon> = {
  client: Monitor,
  cdn: Globe,
  apiGateway: Waypoints,
  loadBalancer: Split,
  compute: Server,
  serverless: Zap,
  worker: Cpu,
  cache: Layers,
  rdbms: Database,
  nosql: Boxes,
  objectStorage: HardDrive,
  queue: Inbox,
  external: Cloud,
};

export function familyIcon(family: string): LucideIcon {
  return FAMILY_ICONS[family] ?? Box;
}
