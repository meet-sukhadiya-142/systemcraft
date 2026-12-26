import type { ArchitectureDoc, Move, MoveError, MoveId } from '@systemcraft/domain';
import { addCache } from './add_cache.js';
import { apigwToAlb } from './apigw_to_alb.js';
import { refuse, type Rewrite } from './edit.js';
import { removeOptional } from './remove_optional.js';
import {
  addReadReplicas,
  dynamoCapacityMode,
  enableMultiAz,
  restToHttp,
  scaleHorizontal,
  scaleVertical,
  toGraviton,
} from './resize.js';
import { asyncViaQueue, swapVariant } from './swap.js';

const REWRITES: Readonly<Partial<Record<MoveId, Rewrite>>> = {
  swap: swapVariant,
  make_async_via_queue: asyncViaQueue,
  apigw_to_alb: apigwToAlb,
  apigw_rest_to_http: restToHttp,
  to_graviton: toGraviton,
  add_read_replicas: addReadReplicas,
  add_cache: addCache,
  dynamo_capacity_mode: dynamoCapacityMode,
  enable_multi_az: enableMultiAz,
  remove_optional: removeOptional,
  scale_vertical: scaleVertical,
  scale_horizontal: scaleHorizontal,
};

/**
 * CONTRACTS §8: one move on a copy of the design. Pure and structural: the caller checks the policy before it and
 * validates the result after it.
 */
export function applyMove(doc: ArchitectureDoc, move: Move): ArchitectureDoc | MoveError {
  const rewrite = REWRITES[move.moveId];
  if (!rewrite) return refuse(move, `${move.moveId} is not available yet`, 'E_MOVE_UNKNOWN');
  if (move.targetIds.length !== 1) return refuse(move, 'The move needs exactly one target');
  return rewrite(doc, move);
}
