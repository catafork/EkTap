import { loadKoshiData } from './propose.js';
import type { KoshiDataFile, KoshiRoute } from './types.js';

export type AccuracyRow = {
  id: number;
  route: string;
  distanceKm: number;
  terrain: KoshiRoute['terrain'];
  officialRupees: number;
  calculatedRupees: number;
  diffRupees: number;
  absDiffRupees: number;
  rateUsedTenThousandths: number;
};

export type AccuracyReport = {
  disclaimer: string;
  totalRows: number;
  comparableRows: number;
  meanAbsErrorRupees: number;
  maxAbsErrorRupees: number;
  withinFiveRupeesCount: number;
  rows: AccuracyRow[];
};

function rateForRoute(koshi: KoshiDataFile, route: KoshiRoute): number {
  if (route.terrain === 'HILLY') return koshi.perKmTenThousandths.hilly;
  if (route.distanceKm <= 35) return koshi.perKmTenThousandths.localUpTo35Km;
  if (route.distanceKm <= 250) return koshi.perKmTenThousandths.teraiMedium35To250Km;
  return koshi.perKmTenThousandths.teraiLongAbove250Km;
}

export function buildLeaveOneOutReport(koshi: KoshiDataFile): AccuracyReport {
  const rows: AccuracyRow[] = koshi.routes.map((route) => {
    const rateUsedTenThousandths = rateForRoute(koshi, route);
    const calculatedRupees = Math.round((route.distanceKm * rateUsedTenThousandths) / 10_000);
    const diffRupees = calculatedRupees - route.fareRupees;
    return {
      id: route.id,
      route: route.route,
      distanceKm: route.distanceKm,
      terrain: route.terrain,
      officialRupees: route.fareRupees,
      calculatedRupees,
      diffRupees,
      absDiffRupees: Math.abs(diffRupees),
      rateUsedTenThousandths,
    };
  });

  const pureTerrainRows = rows.filter((row) => row.terrain !== 'MIXED');
  const sumAbs = pureTerrainRows.reduce((sum, row) => sum + row.absDiffRupees, 0);
  const maxAbs = pureTerrainRows.reduce((max, row) => Math.max(max, row.absDiffRupees), 0);
  const withinFive = pureTerrainRows.filter((row) => row.absDiffRupees <= 5).length;

  return {
    disclaimer: 'Report only, not a charging price. Mixed Terai/hill routes differ because the PDF gives total km only.',
    totalRows: rows.length,
    comparableRows: pureTerrainRows.length,
    meanAbsErrorRupees: pureTerrainRows.length === 0 ? 0 : Math.round((sumAbs / pureTerrainRows.length) * 100) / 100,
    maxAbsErrorRupees: maxAbs,
    withinFiveRupeesCount: withinFive,
    rows,
  };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return entry.replace(/\\/g, '/').endsWith('tools/fares/report.ts');
}

if (isMainModule()) {
  const report = buildLeaveOneOutReport(loadKoshiData());
  console.log(report.disclaimer);
  console.log(`Total official routes: ${report.totalRows} | Pure Terai/Hilly routes: ${report.comparableRows}`);
  console.log(`Mean abs error (pure routes): Rs ${report.meanAbsErrorRupees} | Max abs error: Rs ${report.maxAbsErrorRupees}`);
  console.log(`Within Rs 5: ${report.withinFiveRupeesCount}/${report.comparableRows}`);
  for (const row of report.rows) {
    const sign = row.diffRupees > 0 ? '+' : '';
    console.log(
      `#${String(row.id).padStart(2, ' ')} ${row.route.padEnd(40, ' ')} ${String(row.distanceKm).padStart(3, ' ')}km [${row.terrain.padEnd(5, ' ')}] official=Rs ${row.officialRupees} calc=Rs ${row.calculatedRupees} diff=${sign}${row.diffRupees}`,
    );
  }
}
