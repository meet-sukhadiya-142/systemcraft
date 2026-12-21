import type { ConfirmedRequirement, PreviewPolicy } from '@systemcraft/domain';

// The worker's policy channel (CONTRACTS §7 setPolicy / recheckPolicy). The worker arrives with E2-D2-01; until then
// the port records nothing. The store always sends the full requirement, never a bare revision number.

export type PolicyPort = {
  setPolicy(policy: PreviewPolicy): unknown;
  recheckPolicy(): unknown;
};

const noop: PolicyPort = { setPolicy: () => undefined, recheckPolicy: () => undefined };
let port: PolicyPort = noop;

export function setPolicyPort(next: PolicyPort | null): void {
  port = next ?? noop;
}

export async function sendPolicy(requirement: ConfirmedRequirement | null): Promise<void> {
  await port.setPolicy({ requirement, traits: requirement?.traits ?? [] });
  await port.recheckPolicy();
}
