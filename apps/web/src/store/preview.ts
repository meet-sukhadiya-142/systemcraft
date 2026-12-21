import type { EngineInput } from '@systemcraft/domain';

// DEV-2 §3 edit cycle step 2. The preview worker (CONTRACTS §7) arrives with E2-D2-01; until then the submitter is a
// no-op hook. The store calls it after every committed edit except position-only ones.

type Submitter = (input: () => EngineInput) => void;

let submitter: Submitter = () => undefined;

export function setPreviewSubmitter(next: Submitter | null): void {
  submitter = next ?? (() => undefined);
}

export function requestPreview(input: () => EngineInput): void {
  submitter(input);
}
