import type { EpochSeconds } from '../shared/cardRecord.js';
import type { FareTable } from '../shared/fares.js';
import type { Db } from './db/client.js';
import { fareTables } from './db/schema.js';

export function epochSeconds(at: Date): EpochSeconds {
  return Math.floor(at.getTime() / 1000);
}

/** Every version of every region's fares, for shared/fares.ts to choose from and calculate with. */
export async function loadFareTables(db: Db): Promise<FareTable[]> {
  const rows = await db.select().from(fareTables);
  return rows.map((row) => ({
    region: row.region,
    effectiveFrom: epochSeconds(row.effectiveFrom),
    slabs: row.slabs,
    aboveTopSlabPaisa: row.aboveTopSlabPaisa,
  }));
}
