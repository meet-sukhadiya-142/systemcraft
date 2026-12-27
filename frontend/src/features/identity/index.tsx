import type { AppRoute } from '@/shared/route';
import { AccountSettingsPage } from './AccountSettingsPage';
import { InvitePage } from './InvitePage';
import { WorkspaceSettingsPage } from './WorkspaceSettingsPage';

// Module 06 (IAM-07) identity screens. The sign-in and sign-up pages stay in features/auth.

export { InviteForm } from './InviteForm';
export { AI_PROVIDER_SETTINGS_PATH, AiProviderSection, aiProviderLabel } from './AiProviderSection';
export { canManage, ROLE_DESCRIPTION, ROLE_LABEL } from './roles';
export { SwitchWorkspaceOffer, workspaceOfMissing } from './SwitchWorkspaceOffer';
export { CreateWorkspaceDialog, WorkspaceSwitcher } from './WorkspaceSwitcher';

export const routes: AppRoute[] = [
  { path: '/invite/:token', element: <InvitePage />, public: true },
  { path: '/settings/account', element: <AccountSettingsPage /> },
  { path: '/settings/workspace', element: <WorkspaceSettingsPage /> },
];
