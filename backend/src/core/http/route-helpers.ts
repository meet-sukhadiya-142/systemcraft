import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ErrorEnvelope } from '@systemcraft/domain';

/** Every non-2xx JSON body is the §4 envelope. */
export const errorResponses = { '4xx': ErrorEnvelope, '5xx': ErrorEnvelope } as const;

export const NoContent = z.null().describe('No content');
export const NotModified = z.null().describe('Not modified: the If-None-Match ETag is current');

function etagMatches(header: string | undefined, etag: string): boolean {
  if (header === undefined) {
    return false;
  }
  return header.split(',').some((candidate) => {
    const tag = candidate.trim().replace(/^W\//, '');
    return tag === '*' || tag === etag;
  });
}

/** CONTRACTS §1: bundle-backed reads carry ETag = the bundle digest; true when the client's copy is current. */
export function isNotModified(
  request: FastifyRequest,
  reply: FastifyReply,
  digest: string,
): boolean {
  const etag = `"${digest}"`;
  reply.header('etag', etag);
  reply.header('cache-control', 'no-cache');
  return etagMatches(request.headers['if-none-match'], etag);
}

/** Builds a value on first use: route plugins never touch their dependencies at registration time. */
export function lazy<T>(build: () => T): () => T {
  let cached: { value: T } | null = null;
  return () => (cached ??= { value: build() }).value;
}
