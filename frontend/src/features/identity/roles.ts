import type { Role } from '@systemcraft/domain';

// Module 06 §2.2: the four workspace roles as people read them.

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  editor: 'Editor',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  owner: 'Everything, including deleting the workspace',
  admin: 'Manage members, invitations and settings',
  editor: 'Create and change projects',
  viewer: 'Open and inspect, read only',
};

/** Owners and admins manage members, invitations and settings. */
export const canManage = (role: Role) => role === 'owner' || role === 'admin';
