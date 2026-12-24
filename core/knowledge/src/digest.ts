import { hashCanonical, type Knowledge } from '@systemcraft/domain';

/** KNW-FR-02: the knowledge digest every AI job and the preview worker pin: SHA-256 of the canonical bundle. */
export const knowledgeDigest = (content: Omit<Knowledge, 'digest'>): string =>
  hashCanonical(content);
