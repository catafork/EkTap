import type { DotmRoute, FareSlab, ProposedFareTable } from './types.js';

export const MAX_SLABS = 50;
export const MIN_FARE_PAISA = 100;
export const MAX_FARE_PAISA = 1_000_000;
export const MAX_JUMP_PERCENT = 30;
export const REGION_PATTERN = /^[A-Z][A-Z0-9_]{1,49}$/;

export function validateSlabs(slabs: readonly FareSlab[], aboveTopSlabPaisa: number): void {
  if (slabs.length === 0) {
    throw new Error('At least one slab is required.');
  }
  if (slabs.length > MAX_SLABS) {
    throw new Error(`Slab count ${slabs.length} exceeds the maximum of ${MAX_SLABS}.`);
  }

  let previousKm = 0;
  let previousFarePaisa = 0;
  for (let i = 0; i < slabs.length; i += 1) {
    const slab = slabs[i];
    if (!Number.isFinite(slab.upToKm) || slab.upToKm <= previousKm) {
      throw new Error(`Slab ${i + 1} upToKm (${slab.upToKm}) must increase strictly above ${previousKm}.`);
    }
    if (!Number.isSafeInteger(slab.farePaisa) || slab.farePaisa % 100 !== 0) {
      throw new Error(`Slab ${i + 1} farePaisa (${slab.farePaisa}) must be whole rupees in integer paisa.`);
    }
    if (slab.farePaisa < MIN_FARE_PAISA || slab.farePaisa > MAX_FARE_PAISA) {
      throw new Error(`Slab ${i + 1} farePaisa (${slab.farePaisa}) must be between Rs 1 and Rs 10,000.`);
    }
    if (slab.farePaisa < previousFarePaisa) {
      throw new Error(
        `Slab ${i + 1} farePaisa (${slab.farePaisa}) cannot be less than previous slab fare (${previousFarePaisa}).`,
      );
    }
    previousKm = slab.upToKm;
    previousFarePaisa = slab.farePaisa;
  }

  if (!Number.isSafeInteger(aboveTopSlabPaisa) || aboveTopSlabPaisa % 100 !== 0) {
    throw new Error(`aboveTopSlabPaisa (${aboveTopSlabPaisa}) must be whole rupees in integer paisa.`);
  }
  if (aboveTopSlabPaisa < MIN_FARE_PAISA || aboveTopSlabPaisa > MAX_FARE_PAISA) {
    throw new Error(`aboveTopSlabPaisa (${aboveTopSlabPaisa}) must be between Rs 1 and Rs 10,000.`);
  }
  if (aboveTopSlabPaisa < previousFarePaisa) {
    throw new Error(
      `aboveTopSlabPaisa (${aboveTopSlabPaisa}) cannot be less than top slab fare (${previousFarePaisa}).`,
    );
  }
}

export function validateProposal(proposal: ProposedFareTable): void {
  if (!REGION_PATTERN.test(proposal.region)) {
    throw new Error(`Invalid region "${proposal.region}".`);
  }
  if (!proposal.noticeUrl.startsWith('https://')) {
    throw new Error(`Proposal "${proposal.id}" must link to an https notice URL.`);
  }
  if (!proposal.noticeDate.trim()) {
    throw new Error(`Proposal "${proposal.id}" must include a noticeDate.`);
  }
  if (proposal.label === 'ESTIMATED') {
    throw new Error(`Proposal "${proposal.id}" is ESTIMATED and must not be queued for approval.`);
  }
  validateSlabs(proposal.slabs, proposal.aboveTopSlabPaisa);
}

export function findLargeFareJumps(
  previous: readonly DotmRoute[],
  current: readonly DotmRoute[],
  maxJumpPercent = MAX_JUMP_PERCENT,
): { route: string; previousPaisa: number; currentPaisa: number; increasePercent: number }[] {
  const byKey = new Map<string, DotmRoute>();
  for (const row of previous) {
    byKey.set(`${row.origin.toLowerCase()}|${row.destination.toLowerCase()}`, row);
  }
  const flagged: {
    route: string;
    previousPaisa: number;
    currentPaisa: number;
    increasePercent: number;
  }[] = [];
  for (const row of current) {
    const old = byKey.get(`${row.origin.toLowerCase()}|${row.destination.toLowerCase()}`);
    if (!old || old.normalFarePaisa <= 0) continue;
    const increasePercent = ((row.normalFarePaisa - old.normalFarePaisa) * 100) / old.normalFarePaisa;
    if (increasePercent > maxJumpPercent) {
      flagged.push({
        route: `${row.origin} -> ${row.destination}`,
        previousPaisa: old.normalFarePaisa,
        currentPaisa: row.normalFarePaisa,
        increasePercent: Math.round(increasePercent * 10) / 10,
      });
    }
  }
  return flagged;
}

export function assertNoExcessiveJumps(
  previous: readonly DotmRoute[],
  current: readonly DotmRoute[],
  maxJumpPercent = MAX_JUMP_PERCENT,
): void {
  const flagged = findLargeFareJumps(previous, current, maxJumpPercent);
  if (flagged.length > 0) {
    const sample = flagged
      .slice(0, 3)
      .map((item) => `${item.route} (+${item.increasePercent}%)`)
      .join(', ');
    throw new Error(
      `Fare jump exceeded ${maxJumpPercent}% on ${flagged.length} route(s): ${sample}.`,
    );
  }
}
