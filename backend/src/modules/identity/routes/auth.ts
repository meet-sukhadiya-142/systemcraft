import {
  AppError,
  codePointLength,
  idSchema,
  judgeSessionRequestSchema,
  listSessionsResponseSchema,
  loginRequestSchema,
  meSchema,
  setActiveWorkspaceRequestSchema,
  signupRequestSchema,
  updateOnboardingRequestSchema,
} from '@systemcraft/domain';
import { schema } from '@systemcraft/db';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ctxOf, type ModuleContext, requireDb } from '#core/http/context.js';
import { rateLimited } from '#core/security/rate-limit.js';
import { requireWorkspace } from '../access.js';
import {
  createUser,
  ensureJudges,
  ensureLanding,
  findUser,
  findUserByEmail,
  hashPassword,
  meOf,
  setTourStatus,
} from '../accounts.js';
import { audit, emailHash } from '../audit.js';
import { acceptInvitation } from '../invitations.js';
import { burnPasswordCheck, verifyPassword } from '../password.js';
import {
  cookieOptions,
  revokeSession,
  SESSION_COOKIE,
  sameSecret,
  sessionIdOf,
  startSession,
} from '../sessions.js';
import {
  createWorkspace,
  landingWorkspace,
  personalWorkspaceName,
  setActiveWorkspace,
} from '../workspaces.js';

const { sessions, users } = schema;

/** What `GET /api/meta` reports about sign-up, from the effective `auth.signup` setting. */
export async function signupGate(
  ctx: ModuleContext,
): Promise<{ accessCodeRequired: boolean; invitationRequired: boolean }> {
  const gate = (await ctx.settings.platform())['auth.signup'];
  return {
    accessCodeRequired: gate === 'invite_or_code',
    invitationRequired: gate === 'invite_only',
  };
}

/** The judges' guest path exists only on crest (T1), where JUDGE_ACCESS_CODE is required. */
export const judgeAccessOpen = (ctx: ModuleContext): boolean =>
  ctx.env.appEnv === 'crest' && Boolean(ctx.env.judgeAccessCode);

// CONTRACTS §5.1: sign-up, sign-in, sign-out, the judge guest path, the current account, the active
// workspace, onboarding tours and the caller's sessions (module 06 IAM-03, IAM-04, IAM-09).
export const authRoutes: FastifyPluginAsyncZod<{ ctx: ModuleContext }> = async (app, { ctx }) => {
  const tags = ['identity'];
  const open = { public: true };
  const limiter = ctx.limiters.login;

  const refuseWhenLimited = (reply: FastifyReply, keys: string[]) => {
    const retryAfter = Math.max(...keys.map((key) => limiter.retryAfter(key)));
    if (!retryAfter) return;
    reply.header('retry-after', String(retryAfter));
    throw rateLimited(retryAfter);
  };

  app.post(
    '/api/auth/signup',
    { config: open, schema: { tags, body: signupRequestSchema, response: { 201: meSchema } } },
    async (request, reply) => {
      const db = requireDb(ctx);
      const { accessCode, invitationToken, password, ...account } = request.body;
      const settings = await ctx.settings.platform();
      const ipKey = `ip:${request.ip}`;
      refuseWhenLimited(reply, [ipKey]);
      // IAM-FR-04: an invitation needs no access code; otherwise the gate decides.
      if (!invitationToken) {
        const gate = settings['auth.signup'];
        if (gate === 'invite_only') {
          throw new AppError(
            'E_ACCESS_DENIED',
            'Sign-up needs an invitation link from a workspace.',
          );
        }
        if (gate === 'invite_or_code' && !sameSecret(accessCode ?? '', ctx.env.accessCode)) {
          limiter.hit(ipKey);
          throw new AppError('E_ACCESS_DENIED', 'The team access code is not valid.', {
            details: [{ field: '/accessCode' }],
          });
        }
      }
      const minLength = settings['auth.passwordMinLength'];
      if (codePointLength(password) < minLength) {
        throw new AppError('E_WEAK_PASSWORD', `Use at least ${minLength} characters.`, {
          details: [{ field: '/password' }],
        });
      }
      // Surrounding spaces don't make the email a different password (ACC-11).
      if (password.normalize('NFC').trim().toLowerCase() === account.email) {
        throw new AppError('E_WEAK_PASSWORD', 'Choose a password that is not your email.', {
          details: [{ field: '/password' }],
        });
      }
      const passwordHash = await hashPassword(password);
      const me = await db.transaction(async (tx) => {
        const user = await createUser(tx, { ...account, passwordHash });
        // Through an invitation the person joins that workspace; otherwise they get their own (IAM-FR-03).
        const workspaceId = invitationToken
          ? (await acceptInvitation(tx, { userId: user.id, email: user.email }, invitationToken))
              .workspaceId
          : (
              await createWorkspace(tx, {
                name: personalWorkspaceName(user.firstName),
                ownerId: user.id,
                // D-51: the sign-up workspace is the user's default and cannot be deleted.
                isDefault: true,
              })
            ).id;
        const session = await startSession(tx, ctx, reply, {
          userId: user.id,
          workspaceId,
          kind: 'user',
          hours: settings['auth.sessionHours'],
        });
        return meOf(tx, user, { kind: 'user', expiresAt: session.expiresAt, workspaceId });
      });
      request.log.info(
        { userId: me.user.userId, invited: Boolean(invitationToken) },
        'account created',
      );
      return reply.code(201).send(me);
    },
  );

  app.post(
    '/api/auth/login',
    { config: open, schema: { tags, body: loginRequestSchema, response: { 200: meSchema } } },
    async (request, reply) => {
      const db = requireDb(ctx);
      const { email, password } = request.body;
      const keys = [`ip:${request.ip}`, `email:${email}`];
      refuseWhenLimited(reply, keys);
      const user = await findUserByEmail(db, email);
      const valid = user
        ? await verifyPassword(password, user.passwordHash)
        : (await burnPasswordCheck(password), false);
      if (!user || !valid) {
        for (const key of keys) limiter.hit(key);
        await audit(db, {
          workspaceId: null,
          actorUserId: null,
          action: 'auth.login_failed',
          targetType: 'user',
          targetId: user?.id ?? null,
          details: { emailHash: emailHash(email) },
        });
        throw new AppError('E_INVALID_CREDENTIALS', 'The email or password is not correct.');
      }
      const settings = await ctx.settings.platform();
      const me = await db.transaction(async (tx) => {
        // Rotate: a cookie from before this sign-in stops working.
        const previous = sessionIdOf(ctx, request.cookies[SESSION_COOKIE]);
        if (previous) await revokeSession(tx, previous);
        const [updated] = await tx
          .update(users)
          .set({ lastLoginAt: new Date() })
          .where(eq(users.id, user.id))
          .returning();
        const workspaceId =
          (await landingWorkspace(tx, user.id)) ?? (await ensureLanding(tx, user));
        const session = await startSession(tx, ctx, reply, {
          userId: user.id,
          workspaceId,
          kind: 'user',
          hours: settings['auth.sessionHours'],
        });
        return meOf(tx, updated!, { kind: 'user', expiresAt: session.expiresAt, workspaceId });
      });
      return me;
    },
  );

  // IAM-FR-13: the judge access code opens a guest session in the Judges workspace (crest only).
  app.post(
    '/api/session',
    {
      config: open,
      schema: { tags, body: judgeSessionRequestSchema, response: { 200: meSchema } },
    },
    async (request, reply) => {
      const db = requireDb(ctx);
      const ipKey = `ip:${request.ip}`;
      refuseWhenLimited(reply, [ipKey]);
      if (!judgeAccessOpen(ctx) || !sameSecret(request.body.accessCode, ctx.env.judgeAccessCode)) {
        limiter.hit(ipKey);
        throw new AppError('E_ACCESS_DENIED', 'The judge access code is not valid.', {
          details: [{ field: '/accessCode' }],
        });
      }
      const judges = await ensureJudges(db);
      if (!judges) {
        request.log.error('the judges guest address belongs to a person; judge access refused');
        throw new AppError('E_UNAVAILABLE', 'Judge access is not available.');
      }
      const settings = await ctx.settings.platform();
      const me = await db.transaction(async (tx) => {
        const previous = sessionIdOf(ctx, request.cookies[SESSION_COOKIE]);
        if (previous) await revokeSession(tx, previous);
        const [updated] = await tx
          .update(users)
          .set({ lastLoginAt: new Date() })
          .where(eq(users.id, judges.user.id))
          .returning();
        const session = await startSession(tx, ctx, reply, {
          userId: judges.user.id,
          workspaceId: judges.workspaceId,
          kind: 'guest',
          hours: settings['auth.sessionHours'],
        });
        return meOf(tx, updated!, {
          kind: 'guest',
          expiresAt: session.expiresAt,
          workspaceId: judges.workspaceId,
        });
      });
      request.log.info('judge session started');
      return me;
    },
  );

  app.post('/api/auth/logout', { config: open, schema: { tags } }, async (request, reply) => {
    const sid = sessionIdOf(ctx, request.cookies[SESSION_COOKIE]);
    if (sid && ctx.db) await revokeSession(ctx.db.db, sid);
    reply.clearCookie(SESSION_COOKIE, cookieOptions(request));
    return reply.code(204).send();
  });

  const meNow = async (request: { ctx: Parameters<typeof ctxOf>[0]['ctx'] }) => {
    const c = ctxOf(request);
    const db = requireDb(ctx);
    return meOf(db, await findUser(db, c.actor.userId), {
      kind: c.actor.kind,
      expiresAt: c.session.expiresAt,
      workspaceId: c.workspace.id,
    });
  };

  app.get('/api/me', { schema: { tags, response: { 200: meSchema } } }, (request) =>
    meNow(request),
  );

  app.patch(
    '/api/me/onboarding',
    { schema: { tags, body: updateOnboardingRequestSchema, response: { 200: meSchema } } },
    async (request) => {
      const { tour, status } = request.body;
      await setTourStatus(requireDb(ctx), ctxOf(request).actor.userId, tour, status);
      return meNow(request);
    },
  );

  // IAM-04: switching changes the session's workspace; the next request works there.
  app.put(
    '/api/me/active-workspace',
    { schema: { tags, body: setActiveWorkspaceRequestSchema, response: { 200: meSchema } } },
    async (request) => {
      const c = ctxOf(request);
      const db = requireDb(ctx);
      const { workspaceId } = request.body;
      await db.transaction(async (tx) => {
        await requireWorkspace(tx, c, workspaceId, 'read');
        await setActiveWorkspace(tx, c.actor.sessionId, workspaceId);
      });
      const user = await findUser(db, c.actor.userId);
      return meOf(db, user, { kind: c.actor.kind, expiresAt: c.session.expiresAt, workspaceId });
    },
  );

  // IAM-09 "Your sessions". The shared Judges account sees only the session it is using.
  app.get(
    '/api/me/sessions',
    { schema: { tags, response: { 200: listSessionsResponseSchema } } },
    async (request) => {
      const c = ctxOf(request);
      const rows = await requireDb(ctx)
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, c.actor.userId),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date()),
            c.actor.kind === 'guest' ? eq(sessions.id, c.actor.sessionId) : undefined,
          ),
        )
        .orderBy(desc(sessions.createdAt))
        .limit(50);
      return {
        sessions: rows.map((row) => ({
          sessionId: row.id,
          kind: row.kind === 'guest' ? ('guest' as const) : ('user' as const),
          workspaceId: row.workspaceId,
          createdAt: row.createdAt.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          current: row.id === c.actor.sessionId,
        })),
      };
    },
  );

  app.delete(
    '/api/me/sessions/:sessionId',
    { schema: { tags, params: z.strictObject({ sessionId: idSchema('ses') }) } },
    async (request, reply) => {
      const c = ctxOf(request);
      const { sessionId } = request.params;
      if (c.actor.kind === 'guest' && sessionId !== c.actor.sessionId) {
        throw new AppError('E_NOT_FOUND', 'No such session.');
      }
      const [row] = await requireDb(ctx)
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(sessions.userId, c.actor.userId),
            isNull(sessions.revokedAt),
          ),
        )
        .returning({ id: sessions.id });
      if (!row) throw new AppError('E_NOT_FOUND', 'No such session.');
      if (sessionId === c.actor.sessionId) {
        reply.clearCookie(SESSION_COOKIE, cookieOptions(request));
      }
      return reply.code(204).send();
    },
  );

  // IAM-05 accept: the accepting session switches to the workspace it joined.
  app.post(
    '/api/invitations/:token/accept',
    {
      schema: {
        tags,
        params: z.strictObject({ token: z.string().max(200) }),
        response: {
          200: z.strictObject({
            workspaceId: idSchema('wsp'),
            projectId: idSchema('prj').nullable(),
          }),
        },
      },
    },
    async (request) => {
      const c = ctxOf(request);
      if (c.actor.kind === 'guest') {
        throw new AppError('E_FORBIDDEN_ROLE', 'Sign up or sign in with your own account first.');
      }
      const db = requireDb(ctx);
      return db.transaction(async (tx) => {
        const user = await findUser(tx, c.actor.userId);
        const accepted = await acceptInvitation(
          tx,
          { userId: user.id, email: user.email },
          request.params.token,
        );
        await setActiveWorkspace(tx, c.actor.sessionId, accepted.workspaceId);
        return accepted;
      });
    },
  );
};
