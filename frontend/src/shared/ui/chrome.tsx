import type { TourId } from '@systemcraft/domain';
import { Compass, LogOut, Moon, PlugZap, Settings, Sparkles, Sun } from 'lucide-react';
import { DropdownMenu as M } from 'radix-ui';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useAiStatus, useMe, useMeta, useSignOut, useUpdateTour } from '@/shared/api/queries';
import { useTheme } from '@/shared/theme';
import { AiConnectionDialog } from './AiConnection';
import { Button } from './button';
import { cn } from './cn';
import { Badge, Spinner } from './misc';
import { Tooltip } from './overlay';

// Header pieces shared by every signed-in page.

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      className="flex items-center gap-2 rounded-lg pr-1 text-text"
      aria-label="SystemCraft home"
    >
      <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
        {/* The same mark as frontend/public/favicon.svg and the docs site (there in dark-theme colours). */}
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="8"
          fill="var(--tile)"
          stroke="var(--line-strong)"
          strokeWidth="1"
        />
        <path d="M10 11 L16 22 L22 11" fill="none" stroke="var(--muted)" strokeWidth="1.6" />
        <circle cx="10" cy="11" r="3.2" fill="var(--accent)" />
        <circle cx="22" cy="11" r="3.2" fill="var(--info)" />
        <circle cx="16" cy="22" r="3.2" fill="var(--accent)" />
      </svg>
      {!compact && <span className="text-[15px] font-semibold tracking-tight">SystemCraft</span>}
    </Link>
  );
}

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon" aria-label={label} onClick={toggle}>
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </Button>
    </Tooltip>
  );
}

const ENV_LABEL: Record<string, string> = {
  local: 'Local',
  preview: 'Preview',
  crest: 'Production',
};

export function EnvBadge() {
  const { data } = useMeta();
  if (!data) return null;
  const label = ENV_LABEL[data.appEnv] ?? data.appEnv;
  return (
    <Tooltip
      content={`Environment ${label} · ${data.aiMode} AI · engine ${data.versions.engine} · catalog ${data.versions.catalog} · prices ${data.versions.pricingSnapshot}`}
    >
      <Badge tone={data.appEnv === 'crest' ? 'info' : 'neutral'} className="hidden sm:inline-flex">
        {label}
      </Badge>
    </Tooltip>
  );
}

/** EDT-NFR-08: a slim, persistent notice on every page while AI responses are simulated. */
export function SimulatedAiBanner() {
  // A workspace on its own key (D-50) is live even where the platform's AI is simulated.
  if (useAiStatus().mode !== 'simulated') return null;
  return (
    <div
      role="note"
      className="flex h-6 shrink-0 items-center justify-center gap-1.5 truncate border-b border-elastic/25 bg-elastic/10 px-3 text-[11px] text-elastic"
    >
      <Sparkles className="h-3 w-3 shrink-0" aria-hidden />
      <span className="truncate">
        <span className="font-semibold">Simulated AI</span>
        <span className="hidden sm:inline">
          {' '}
          — responses are synthetic and are not evidence of model quality
        </span>
      </span>
    </div>
  );
}

export const initials = (first: string, last: string) =>
  ([...first.trim()][0] ?? '').toUpperCase() + ([...last.trim()][0] ?? '').toUpperCase() || '?';

/** A round avatar with the person's initials (shadcn AvatarFallback: neutral, no per-user hue). */
export function Avatar({
  first,
  last,
  className,
}: {
  first: string;
  last: string;
  /** Kept so callers need no change; the avatar is neutral now. */
  seed?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-line bg-tile text-[11px] font-semibold text-text select-none',
        className,
      )}
    >
      {initials(first, last)}
    </span>
  );
}

/**
 * The signed-in account: who you are, the welcome tour for this page, the theme and sign-out.
 * `beforeSignOut` lets a page finish its work (the editor saves pending edits) and veto on failure.
 */
export function UserMenu({
  tour,
  beforeSignOut,
}: {
  tour?: TourId;
  beforeSignOut?: () => Promise<boolean>;
}) {
  const { data: me } = useMe();
  const signOut = useSignOut();
  const updateTour = useUpdateTour();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const [aiOpen, setAiOpen] = useState(false);
  if (!me) return null;
  const { user } = me;
  const name = `${user.firstName} ${user.lastName}`;

  const leave = async () => {
    if (beforeSignOut && !(await beforeSignOut())) {
      toast.error('Could not save your latest edits', {
        description: 'Check your connection, then sign out again.',
      });
      return;
    }
    signOut.mutate(undefined, {
      onSuccess: () => void navigate('/signin', { replace: true }),
      onError: (error) => toast.error('Could not sign out', { description: error.message }),
    });
  };

  return (
    <M.Root>
      <M.Trigger
        aria-label={`Account menu for ${name}`}
        data-tour="user-menu"
        className="ml-1 flex shrink-0 items-center rounded-full p-0.5 outline-none hover:ring-2 hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent data-[state=open]:ring-2 data-[state=open]:ring-accent/60"
      >
        {signOut.isPending ? (
          <span className="flex h-8 w-8 items-center justify-center">
            <Spinner />
          </span>
        ) : (
          <Avatar first={user.firstName} last={user.lastName} seed={user.userId} />
        )}
      </M.Trigger>
      <M.Portal>
        <M.Content
          align="end"
          loop
          sideOffset={8}
          collisionPadding={8}
          className="z-50 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-panel motion-safe:animate-[pop_120ms_ease-out]"
        >
          <div className="flex items-center gap-3 px-2 py-2">
            <Avatar first={user.firstName} last={user.lastName} seed={user.userId} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold" title={name}>
                {name}
              </div>
              <div className="truncate text-xs text-muted" title={user.email}>
                {user.email}
              </div>
            </div>
          </div>
          <MenuSeparator />
          {tour && (
            <MenuItem
              icon={<Compass />}
              onSelect={() => updateTour.mutate({ tour, status: 'not_started' })}
            >
              Take the tour
            </MenuItem>
          )}
          <MenuItem icon={<Settings />} onSelect={() => void navigate('/settings/account')}>
            Account settings
          </MenuItem>
          <MenuItem icon={<PlugZap />} onSelect={() => setAiOpen(true)}>
            AI connection
          </MenuItem>
          <MenuItem icon={theme === 'dark' ? <Sun /> : <Moon />} onSelect={toggle}>
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<LogOut />} onSelect={() => void leave()}>
            Sign out
          </MenuItem>
        </M.Content>
      </M.Portal>
      <AiConnectionDialog open={aiOpen} onOpenChange={setAiOpen} />
    </M.Root>
  );
}

export function MenuItem({
  icon,
  hint,
  children,
  disabled,
  onSelect,
}: {
  icon: ReactNode;
  hint?: string;
  children: ReactNode;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <M.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-text outline-none select-none data-[highlighted]:bg-tile-hover',
        'data-[disabled]:cursor-default data-[disabled]:text-muted',
      )}
    >
      <span className="flex shrink-0 text-muted [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      <span className="flex min-w-0 flex-1">{children}</span>
      {hint && <span className="shrink-0 text-[11px] text-subtle">{hint}</span>}
    </M.Item>
  );
}

export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-line" />;
