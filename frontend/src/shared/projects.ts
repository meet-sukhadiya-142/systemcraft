import type { Role } from '@systemcraft/domain';

/**
 * Who may delete a project (D-49), mirroring the server: a workspace owner or admin, or the editor who
 * created it. The server decides; this only decides whether to offer the action.
 */
export const canDeleteProject = (role: Role, createdByUserId: string | null, userId: string) =>
  role === 'owner' || role === 'admin' || (role === 'editor' && createdByUserId === userId);
