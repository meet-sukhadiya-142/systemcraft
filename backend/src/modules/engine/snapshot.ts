import { AppError, type ArchitectureDoc } from '@systemcraft/domain';

// CONTRACTS §3.1 `settings`: the document's pricing snapshot must be the one this image carries. The engine
// prices with the loaded snapshot only, so a run that names another one is refused rather than silently
// priced with different numbers (ENG-07), as import already does (§5.11).

export function checkPricingSnapshot(
  doc: ArchitectureDoc,
  carried: string,
  field = '/doc/settings/pricingSnapshotId',
): void {
  const named = doc.settings.pricingSnapshotId;
  if (named === carried) return;
  throw new AppError(
    'E_BUNDLE_MISSING',
    `This server has no pricing snapshot "${named}" (it carries "${carried}").`,
    { details: [{ field, expected: carried }] },
  );
}
