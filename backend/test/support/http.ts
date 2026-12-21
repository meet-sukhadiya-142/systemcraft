import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import { ArchitectureDoc, ErrorEnvelope, type HttpErrorCode } from '@systemcraft/domain';
import i1Doc from '@systemcraft/domain/fixtures/doc.i1.json' with { type: 'json' };

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
export type Api = (
  method: Method,
  url: string,
  payload?: object,
) => Promise<LightMyRequestResponse>;

/** Requests carrying one session cookie. */
export function apiAs(app: FastifyInstance, cookie: string): Api {
  return (method, url, payload) =>
    app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload }) });
}

/** Asserts the status and the flat error envelope (A§7.2) and returns the envelope. */
export function expectError(
  response: LightMyRequestResponse,
  status: number,
  code: HttpErrorCode,
): ErrorEnvelope {
  expect(response.statusCode, response.body).toBe(status);
  const envelope = ErrorEnvelope.parse(response.json());
  expect(envelope.code).toBe(code);
  return envelope;
}

export function expectStatus(response: LightMyRequestResponse, status: number): void {
  expect(response.statusCode, response.body).toBe(status);
}

/** A fresh copy of the I1 fixture document. */
export function i1(): ArchitectureDoc {
  return ArchitectureDoc.parse(structuredClone(i1Doc));
}

/** I1 with a different offered load, so its canonical input hash differs from every other `rps`. */
export function i1WithRps(rps: number): ArchitectureDoc {
  const doc = i1();
  return { ...doc, workload: { ...doc.workload, rps } };
}
