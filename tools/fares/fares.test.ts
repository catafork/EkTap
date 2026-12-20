import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { collectDotmRates } from './collect.js';
import { classifyFare } from './label.js';
import { parseDotmPageHtml } from './parser.js';
import { buildKoshiProposals, loadKoshiData } from './propose.js';
import { buildLeaveOneOutReport } from './report.js';
import { assertNoExcessiveJumps, validateProposal, validateSlabs } from './validate.js';

const FIXTURE_PATH = 'tools/fares/fixtures/dotm-pages-find-rental-rates.html';
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempFile(name: string, content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'ektap-fares-'));
  tempDirs.push(dir);
  const filePath = join(dir, name);
  writeFileSync(filePath, content, 'utf8');
  return filePath;
}

describe('DoTM parser and collector using saved fixture', () => {
  it('parses the saved copy of dotm.gov.np without hitting the network', () => {
    const html = readFileSync(FIXTURE_PATH, 'utf8');
    const snapshot = parseDotmPageHtml(html, '2026-12-20T00:00:00.000Z');
    expect(snapshot.passengerRoutes).toHaveLength(280);
    expect(snapshot.cargoRoutes).toHaveLength(47);
    expect(snapshot.notice?.dateText).toBe('2083/01/16 BS');
    expect(snapshot.checksum).toHaveLength(16);
  });

  it('stops on a changed page layout and keeps the last good file', async () => {
    const goodSnapshot = parseDotmPageHtml(
      readFileSync(FIXTURE_PATH, 'utf8'),
      '2026-12-19T00:00:00.000Z',
    );
    const outPath = makeTempFile('dotm-latest.json', JSON.stringify(goodSnapshot, null, 2));

    await expect(
      collectDotmRates({
        outPath,
        fetchImpl: async () => new Response('<html><body>New table layout</body></html>', { status: 200 }),
      }),
    ).rejects.toThrow(/Page layout changed/i);

    const preserved = JSON.parse(readFileSync(outPath, 'utf8')) as { fetchedAt: string; passengerRoutes: unknown[] };
    expect(preserved.fetchedAt).toBe('2026-12-19T00:00:00.000Z');
    expect(preserved.passengerRoutes).toHaveLength(280);
  });

  it('stops on a missing fare and keeps the last good file', async () => {
    const html = `
      <html><body><script>
        var passengerData = [
          {id:1,origin:"Kathmandu",destination:"Pokhara",route:"Kathmandu-Pokhara",distance:"200",oldfare:"700",normalfare:"",deluxefare:"823",superdeluxefare:"988",}
        ];
        var cargoData = [];
      </script></body></html>
    `;
    const outPath = makeTempFile('dotm-latest.json', '{"sentinel":true}');

    await expect(
      collectDotmRates({
        outPath,
        fetchImpl: async () => new Response(html, { status: 200 }),
      }),
    ).rejects.toThrow(/Missing numeric field "passenger\[0\]\.normalfare"/i);

    expect(readFileSync(outPath, 'utf8')).toBe('{"sentinel":true}');
  });

  it('stops when a fare rises by over 30 percent and keeps the last good file', async () => {
    const baseHtml = `
      <html><body><script>
        var passengerData = [
          {id:1,origin:"Kathmandu",destination:"Pokhara",route:"Kathmandu-Pokhara",distance:"200",oldfare:"700",normalfare:"700",deluxefare:"840",superdeluxefare:"1008",}
        ];
        var cargoData = [];
      </script></body></html>
    `;
    const jumpedHtml = baseHtml.replace('normalfare:"700"', 'normalfare:"950"');
    const previous = parseDotmPageHtml(baseHtml, '2026-12-19T00:00:00.000Z');
    const outPath = makeTempFile('dotm-latest.json', JSON.stringify(previous, null, 2));

    expect(() =>
      assertNoExcessiveJumps(previous.passengerRoutes, parseDotmPageHtml(jumpedHtml).passengerRoutes),
    ).toThrow(/exceeded 30%/i);

    await expect(
      collectDotmRates({
        outPath,
        fetchImpl: async () => new Response(jumpedHtml, { status: 200 }),
      }),
    ).rejects.toThrow(/exceeded 30%/i);

    const preserved = JSON.parse(readFileSync(outPath, 'utf8')) as { passengerRoutes: { normalFarePaisa: number }[] };
    expect(preserved.passengerRoutes[0]?.normalFarePaisa).toBe(70_000);
  });
});

describe('slab limits, labels, proposals, and accuracy report', () => {
  it('enforces the 50-slab limit and whole-rupee integer paisa', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ upToKm: i + 1, farePaisa: (i + 1) * 400 }));
    expect(() => validateSlabs(fifty, 20_000)).not.toThrow();

    const fiftyOne = [...fifty, { upToKm: 51, farePaisa: 20_400 }];
    expect(() => validateSlabs(fiftyOne, 20_400)).toThrow(/exceeds the maximum of 50/i);

    expect(() => validateSlabs([{ upToKm: 5, farePaisa: 2450 }], 2400)).toThrow(/whole rupees/i);
    expect(() =>
      validateSlabs(
        [
          { upToKm: 10, farePaisa: 3000 },
          { upToKm: 5, farePaisa: 2000 },
        ],
        3000,
      ),
    ).toThrow(/increase strictly/i);

    expect(() =>
      validateSlabs(
        [
          { upToKm: 5, farePaisa: 3000 },
          { upToKm: 10, farePaisa: 2500 },
        ],
        3000,
      ),
    ).toThrow(/cannot be less than previous slab fare/i);

    expect(() =>
      validateSlabs([{ upToKm: 5, farePaisa: 3000 }], 2500),
    ).toThrow(/cannot be less than top slab fare/i);
  });

  it('labels fares honestly and never applies Kathmandu fares outside the Valley', () => {
    expect(
      classifyFare({
        region: 'KOSHI_BIRATNAGAR_DHARAN',
        fromOfficialNotice: true,
        fromGovernmentRatePerKm: false,
        knownRegionAndTerrain: true,
        farePaisa: 14_900,
        sourceRegion: 'KOSHI',
      }).label,
    ).toBe('OFFICIAL');

    expect(
      classifyFare({
        region: 'KOSHI_LOCAL',
        fromOfficialNotice: false,
        fromGovernmentRatePerKm: true,
        knownRegionAndTerrain: true,
        farePaisa: 8_900,
        sourceRegion: 'KOSHI',
      }).label,
    ).toBe('CALCULATED');

    const unknown = classifyFare({
      region: 'UNKNOWN_REGION',
      fromOfficialNotice: false,
      fromGovernmentRatePerKm: false,
      knownRegionAndTerrain: false,
      farePaisa: null,
    });
    expect(unknown.label).toBe('ESTIMATED');
    expect(unknown.farePaisa).toBeNull();
    expect(unknown.reason).toContain('No verified fare');

    expect(() =>
      classifyFare({
        region: 'KOSHI_LOCAL',
        fromOfficialNotice: true,
        fromGovernmentRatePerKm: false,
        knownRegionAndTerrain: true,
        farePaisa: 2400,
        sourceRegion: 'KATHMANDU_VALLEY',
      }),
    ).toThrow(/Kathmandu Valley/i);
  });

  it('generates only KOSHI_LOCAL and KOSHI_BIRATNAGAR_DHARAN with exact official full fare', () => {
    const koshi = loadKoshiData();
    const proposals = buildKoshiProposals(koshi);
    expect(proposals).toHaveLength(2);

    const local = proposals.find((p) => p.region === 'KOSHI_LOCAL');
    expect(local?.label).toBe('CALCULATED');
    expect(local?.slabs).toHaveLength(35);
    expect(local?.slabs[0]?.upToKm).toBe(1);
    expect(local?.slabs[34]?.upToKm).toBe(35);
    expect(local?.noticeUrl).toContain('moial.koshi.gov.np');

    const route = proposals.find((p) => p.region === 'KOSHI_BIRATNAGAR_DHARAN');
    expect(route?.label).toBe('CALCULATED');
    expect(route?.slabs).toHaveLength(41);
    expect(route?.aboveTopSlabPaisa).toBe(14_900);
    expect(route?.notes.join(' ')).toContain('Only the full 41 km fare');

    const fareAtKm = (km: number): number => {
      if (!route) throw new Error('Missing KOSHI_BIRATNAGAR_DHARAN proposal');
      const slab = route.slabs.find((s) => km <= s.upToKm);
      return slab ? slab.farePaisa : route.aboveTopSlabPaisa;
    };

    expect(fareAtKm(1)).toBe(400);
    expect(fareAtKm(20)).toBe(7_400);
    expect(fareAtKm(40)).toBe(14_400);
    expect(fareAtKm(41)).toBe(14_900);
    expect(fareAtKm(45)).toBe(14_900);

    for (let km = 2; km <= 41; km += 1) {
      expect(fareAtKm(km)).toBeGreaterThanOrEqual(fareAtKm(km - 1));
    }

    for (const proposal of proposals) {
      expect(() => validateProposal(proposal)).not.toThrow();
    }
    expect(() =>
      validateProposal({ ...route!, id: 'bad', label: 'ESTIMATED' }),
    ).toThrow(/ESTIMATED/i);
  });

  it('computes the leave-one-out accuracy report from the official Koshi dataset', () => {
    const report = buildLeaveOneOutReport(loadKoshiData());
    expect(report.disclaimer).toContain('Report only, not a charging price');
    expect(report.totalRows).toBe(63);
    expect(report.comparableRows).toBe(56);
    expect(report.meanAbsErrorRupees).toBeLessThan(2);
    expect(report.withinFiveRupeesCount).toBe(55);
  });
});
