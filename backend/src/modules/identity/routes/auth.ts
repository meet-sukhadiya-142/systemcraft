import {
  AppError,
  judgeSessionRequestSchema,
  loginRequestSchema,
  meSchema,
  signupRequestSchema,
  updateOnboardingRequestSchema,
} from '@systemcraft/domain';
import { eq } from 'drizzle-orm';
import { schema } from '@systemcraft/db';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { authOf, type ModuleContext, requireDb } from '#core/http/context.js';
import { rateLimited } from '#core/security/rate-limit.js';
import {
  createUser,
  findUser,
  findUserByEmail,
  judgeUser,
  meOf,
  setTourStatus,
} from '../accounts.js';
import { burnPasswordCheck, verifyPassword } from '../password.js';
import {
  cookieOptions,
  lookupSession,
  revokeSession,
  SESSION_COOKIE,
  sameSecret,
  startSession,
} from '../sessions.js';

const { users } = schema;

/** Sign-up is open on a laptop; anywhere reachable by others it needs the team access code. */
export const signupNeedsAccessCode = (ctx: ModuleContext): boolean => ctx.env.appEnv !== 'local';

/** The judges' guest path exists only on crest (T1), where JUDGE_ACCESS_CODE is required. */
export const judgeAccessOpen = (ctx: ModuleContext): boolean =>
  ctx.env.appEnv === 'crest' && Boolean(ctx.env.judgeAccessCode);

// CONTRACTS §5.1: sign-up, sign-in, sign-out, the current account and onboarding state.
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
      const { accessCode, ...account } = request.body;
      const ipKey = `ip:${request.ip}`;
      refuseWhenLimited(reply, [ipKey]);
      if (signupNeedsAccessCode(ctx) && !sameSecret(accessCode ?? '', ctx.env.accessCode)) {
        limiter.hit(ipKey);
        throw new AppError('E_ACCESS_DENIED', 'The team access code is not valid.', {
          details: [{ field: '/accessCode' }],
        });
      }
      if (account.password.normalize('NFC').toLowerCase() === account.email) {
        throw new AppError('E_WEAK_PASSWORD', 'Choose a password that is not your email.', {
          details: [{ field: '/password' }],
        });
      }
      const user = await createUser(db, account);
      const expiresAt = await startSession(db, ctx, reply, user.id);
      request.log.info({ userId: user.id }, 'account created');
      return reply.code(201).send(meOf(user, expiresAt));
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
        throw new AppError('E_INVALID_CREDENTIALS', 'The email or password is not correct.');
      }
      // Rotate: a cookie from before this sign-in stops working.
      const previous = await lookupSession(ctx, request.cookies[SESSION_COOKIE]);
      if (previous) await revokeSession(db, previous.sessionId);
      const [updated] = await db
        .update(users)
        .set({ lastLoginAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      const expiresAt = await startSession(db, ctx, reply, user.id);
      return meOf(updated!, expiresAt);
    },
  );

  // 06 IAM-FR-13: the judge access code opens a session on the shared Judges guest account.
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
      const judge = await judgeUser(db);
      if (!judge) {
        request.log.error('the judges guest address belongs to a person; judge access refused');
        throw new AppError('E_UNAVAILABLE', 'Judge access is not available.');
      }
      const previous = await lookupSession(ctx, request.cookies[SESSION_COOKIE]);
      if (previous) await revokeSession(db, previous.sessionId);
      const [updated] = await db
        .update(users)
        .set({ lastLoginAt: new Date() })
        .where(eq(users.id, judge.id))
        .returning();
      const expiresAt = await startSession(db, ctx, reply, judge.id);
      request.log.info('judge session started');
      return meOf(updated!, expiresAt);
    },
  );

  app.post('/api/auth/logout', { config: open, schema: { tags } }, async (request, reply) => {
    const session = await lookupSession(ctx, request.cookies[SESSION_COOKIE]);
    if (session && ctx.db) await revokeSession(ctx.db.db, session.sessionId);
    reply.clearCookie(SESSION_COOKIE, cookieOptions(request));
    return reply.code(204).send();
  });

  app.get('/api/me', { schema: { tags, response: { 200: meSchema } } }, async (request) => {
    const auth = authOf(request);
    return meOf(await findUser(requireDb(ctx), auth.userId), auth.expiresAt);
  });

  app.patch(
    '/api/me/onboarding',
    { schema: { tags, body: updateOnboardingRequestSchema, response: { 200: meSchema } } },
    async (request) => {
      const auth = authOf(request);
      const { tour, status } = request.body;
      return meOf(await setTourStatus(requireDb(ctx), auth.userId, tour, status), auth.expiresAt);
    },
  );
};
