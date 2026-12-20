import type { FareLabel } from './types.js';

export type FareClassification = {
  region: string;
  label: FareLabel;
  farePaisa: number | null;
  reason: string;
};

export function isKathmanduRegion(region: string): boolean {
  return region.toUpperCase().startsWith('KATHMANDU');
}

export function classifyFare(input: {
  region: string;
  fromOfficialNotice: boolean;
  fromGovernmentRatePerKm: boolean;
  knownRegionAndTerrain: boolean;
  farePaisa: number | null;
  sourceRegion?: string;
}): FareClassification {
  if (input.farePaisa === null || !Number.isSafeInteger(input.farePaisa) || input.farePaisa <= 0) {
    return {
      region: input.region,
      label: 'ESTIMATED',
      farePaisa: null,
      reason: `No verified fare is known for ${input.region}.`,
    };
  }

  if (
    input.sourceRegion &&
    isKathmanduRegion(input.sourceRegion) &&
    !isKathmanduRegion(input.region)
  ) {
    throw new Error(
      `Refused to apply Kathmandu Valley fare to region "${input.region}".`,
    );
  }

  if (input.fromOfficialNotice) {
    return {
      region: input.region,
      label: 'OFFICIAL',
      farePaisa: input.farePaisa,
      reason: 'Copied directly from a published government notice.',
    };
  }

  if (input.fromGovernmentRatePerKm && input.knownRegionAndTerrain) {
    return {
      region: input.region,
      label: 'CALCULATED',
      farePaisa: input.farePaisa,
      reason: 'Calculated from the published government per-km rate for a known region and terrain.',
    };
  }

  return {
    region: input.region,
    label: 'ESTIMATED',
    farePaisa: input.farePaisa,
    reason: 'Not copied from an official notice or verified regional per-km rate.',
  };
}
