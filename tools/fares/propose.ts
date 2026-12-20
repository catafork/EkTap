import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { writeJsonAtomic } from './collect.js';
import { classifyFare } from './label.js';
import type { FareSlab, KoshiDataFile, ProposalsFile, ProposedFareTable } from './types.js';
import { validateProposal } from './validate.js';

export const KOSHI_DATA_PATH = 'tools/fares/data/koshi-2083-03-23.json';
export const PROPOSALS_JSON_OUT = 'tools/fares/data/proposals.json';
export const PROPOSALS_TS_OUT = 'src/data/fareProposals.ts';

function roundToNearestRupeePaisa(paisa: number): number {
  return Math.round(paisa / 100) * 100;
}

export function loadKoshiData(path = KOSHI_DATA_PATH): KoshiDataFile {
  return JSON.parse(readFileSync(resolve(path), 'utf8')) as KoshiDataFile;
}

export function buildKoshiProposals(
  koshi: KoshiDataFile,
  effectiveFrom = '2026-12-21T00:00:00.000Z',
): ProposedFareTable[] {
  const localSlabs: FareSlab[] = [];
  for (let km = 1; km <= 35; km += 1) {
    const rawPaisa = Math.round((km * 1000 * koshi.perKmTenThousandths.localUpTo35Km) / 100_000);
    const farePaisa = roundToNearestRupeePaisa(rawPaisa);
    const check = classifyFare({
      region: 'KOSHI_LOCAL',
      fromOfficialNotice: false,
      fromGovernmentRatePerKm: true,
      knownRegionAndTerrain: true,
      farePaisa,
      sourceRegion: 'KOSHI',
    });
    if (check.label !== 'CALCULATED' || check.farePaisa === null) {
      throw new Error(`Unexpected label for KOSHI_LOCAL km ${km}.`);
    }
    localSlabs.push({ upToKm: km, farePaisa: check.farePaisa });
  }

  const localProposal: ProposedFareTable = {
    id: 'koshi-local-2083-03-23',
    region: 'KOSHI_LOCAL',
    title: 'Koshi local buses (1 to 35 km)',
    label: 'CALCULATED',
    effectiveFrom,
    noticeDate: `${koshi.noticeDateBs} BS`,
    noticeUrl: koshi.noticeUrl,
    pdfUrl: koshi.pdfUrl,
    slabs: localSlabs,
    aboveTopSlabPaisa: localSlabs[localSlabs.length - 1].farePaisa,
    notes: [
      'One slab per km using the official Koshi 2083/03/23 local rate of Rs 3.7120/km rounded to whole rupees.',
      'No minimum short-hop fare is printed in the PDF, so confirm 1 to 5 km charges with Koshi MOIAL before going live.',
      'aboveTopSlabPaisa is set to the 35 km cap (Rs 130) because the current backend schema requires a flat value above slab 35; routes past 35 km should use Rs 3.6117/km.',
    ],
    unconfirmed: [
      'Minimum fare for Koshi local buses is not stated in the 2083/03/23 PDF.',
      'Exact concession percentages for students and seniors are not printed in the Koshi PDF.',
      'Backend currently cannot express a continuing per-km rate above 35 km.',
    ],
  };

  const brtDharan = koshi.routes.find(
    (route) => route.origin === 'Biratnagar' && route.destination === 'Dharan',
  );
  if (!brtDharan) {
    throw new Error('Official Biratnagar to Dharan route not found in Koshi data file.');
  }

  const routeCheck = classifyFare({
    region: 'KOSHI_BIRATNAGAR_DHARAN',
    fromOfficialNotice: true,
    fromGovernmentRatePerKm: false,
    knownRegionAndTerrain: true,
    farePaisa: brtDharan.farePaisa,
    sourceRegion: 'KOSHI',
  });
  if (routeCheck.label !== 'OFFICIAL' || routeCheck.farePaisa === null) {
    throw new Error('Unexpected label for KOSHI_BIRATNAGAR_DHARAN.');
  }

  const routeProposal: ProposedFareTable = {
    id: 'koshi-biratnagar-dharan-2083-03-23',
    region: 'KOSHI_BIRATNAGAR_DHARAN',
    title: 'Biratnagar to Dharan (41 km)',
    label: 'OFFICIAL',
    effectiveFrom,
    noticeDate: `${koshi.noticeDateBs} BS`,
    noticeUrl: koshi.noticeUrl,
    pdfUrl: koshi.pdfUrl,
    slabs: [{ upToKm: brtDharan.distanceKm, farePaisa: routeCheck.farePaisa }],
    aboveTopSlabPaisa: routeCheck.farePaisa,
    notes: [
      `Copied directly from Koshi 2083/03/23 PDF row ${brtDharan.id}: ${brtDharan.distanceKm} km, old Rs ${brtDharan.oldFareRupees}, new Rs ${brtDharan.fareRupees}.`,
      'Full 41 km distance costs exactly Rs 149 (14900 paisa). Intermediate stops are not listed in the notice and were not guessed.',
      'Applies identically in reverse (Dharan to Biratnagar). Deluxe adds 20% only with VFTC bluebook certification.',
    ],
    unconfirmed: [
      'Intermediate stop fares along Biratnagar to Dharan are not listed in the official notice.',
      'Super Deluxe (+44%) is not stated in the Koshi 2083/03/23 notice.',
    ],
  };

  const proposals = [localProposal, routeProposal];
  for (const proposal of proposals) {
    validateProposal(proposal);
  }
  return proposals;
}

export function writeProposalsOutputs(
  proposals: ProposedFareTable[],
  jsonOut = PROPOSALS_JSON_OUT,
  tsOut = PROPOSALS_TS_OUT,
  generatedAt = new Date().toISOString(),
): ProposalsFile {
  if (proposals.length === 0) {
    throw new Error('No proposals to write.');
  }
  for (const proposal of proposals) {
    validateProposal(proposal);
  }
  const file: ProposalsFile = {
    generatedAt,
    sourceNoticeCount: 1,
    proposals,
  };
  writeJsonAtomic(resolve(jsonOut), file);
  const tsContent = `import type { FareSlab } from '../../shared/fares';

export type ProposalLabel = 'OFFICIAL' | 'CALCULATED' | 'ESTIMATED';

export type FareProposal = {
  id: string;
  region: string;
  title: string;
  label: ProposalLabel;
  effectiveFrom: string;
  noticeDate: string;
  noticeUrl: string;
  pdfUrl: string | null;
  slabs: FareSlab[];
  aboveTopSlabPaisa: number;
  notes: string[];
  unconfirmed: string[];
};

export const FARE_PROPOSALS_GENERATED_AT = ${JSON.stringify(generatedAt)};

export const FARE_PROPOSALS: readonly FareProposal[] = ${JSON.stringify(proposals, null, 2)};
`;
  const resolvedTsOut = resolve(tsOut);
  mkdirSync(dirname(resolvedTsOut), { recursive: true });
  writeFileSync(resolvedTsOut, tsContent, 'utf8');
  return file;
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return entry.replace(/\\/g, '/').endsWith('tools/fares/propose.ts');
}

if (isMainModule()) {
  const koshi = loadKoshiData();
  const proposals = buildKoshiProposals(koshi);
  writeProposalsOutputs(proposals);
  console.log(`Wrote ${proposals.length} proposals to ${PROPOSALS_JSON_OUT} and ${PROPOSALS_TS_OUT}.`);
  for (const proposal of proposals) {
    console.log(`- ${proposal.region} [${proposal.label}]: ${proposal.slabs.length} slab(s), top ${proposal.aboveTopSlabPaisa} paisa`);
  }
}
