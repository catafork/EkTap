import { describe, expect, it } from 'vitest';
import {
  computeDotmFormulaStats,
  extractFirstPdfUrl,
  parseDotmRatesHtml,
  quoteDotmFare,
} from './dotm.js';
import {
  DOTM_SNAPSHOT_CARGO_ROUTES,
  DOTM_SNAPSHOT_PASSENGER_ROUTES,
} from './dotmSnapshot.js';

const SAMPLE_HTML = `
<html>
<body>
  <a href="/content/68/fares-effective-from-20830116/">Effective 2083/01/16 Fare Notice</a>
  <script>
    var passengerData = [
      {id:1,origin:"Kathmandu",destination:"Pokhara",route:"Kathmandu-Mugling-Pokhara",distance:"200",oldfare:"700",normalfare:"686",deluxefare:"823",superdeluxefare:"988",},
      {id:2,origin:"Kalaiya",destination:"Palpa",route:"Kalaiya-Tansen-Palpa",distance:"251",oldfare:"922",normalfare:"904",deluxefare:"1085",superdeluxefare:"1302",}
    ];
    var cargoData = [
      {id:"1",origin:"Birgunj",destination:"Kathmandu",teraikm:"128",hillykm:"146",maxfarerate:"38765",}
    ];
  </script>
</body>
</html>
`;

describe('parseDotmRatesHtml', () => {
  it('parses passenger routes, cargo routes, and notice metadata safely', () => {
    const parsed = parseDotmRatesHtml(SAMPLE_HTML);
    expect(parsed.passengerRoutes).toHaveLength(2);
    expect(parsed.passengerRoutes[0]).toEqual({
      id: 1,
      origin: 'Kathmandu',
      destination: 'Pokhara',
      route: 'Kathmandu-Mugling-Pokhara',
      distanceMetres: 200_000,
      oldFarePaisa: 70_000,
      normalFarePaisa: 68_600,
      deluxeFarePaisa: 82_300,
      superDeluxeFarePaisa: 98_800,
    });
    expect(parsed.cargoRoutes).toHaveLength(1);
    expect(parsed.cargoRoutes[0]).toEqual({
      id: 1,
      origin: 'Birgunj',
      destination: 'Kathmandu',
      teraiMetres: 128_000,
      hillyMetres: 146_000,
      maxFarePaisa: 3_876_500,
    });
    expect(parsed.effectiveNotice).toEqual({
      title: 'Effective 2083/01/16 Fare Notice',
      path: '/content/68/fares-effective-from-20830116/',
      url: 'https://dotm.gov.np/content/68/fares-effective-from-20830116/',
      pdfUrl: null,
    });
  });

  it('keeps slashes inside string values intact', () => {
    const html = `
      <script>
        var passengerData = [
          {id:1,origin:"A/B",destination:"C//D",route:"https://example.test/r",distance:"100",oldfare:"400",normalfare:"392",deluxefare:"470",superdeluxefare:"564",}
        ];
      </script>
    `;
    const parsed = parseDotmRatesHtml(html);
    expect(parsed.passengerRoutes[0]?.destination).toBe('C//D');
    expect(parsed.passengerRoutes[0]?.route).toBe('https://example.test/r');
  });

  it('extracts PDF URL from notice HTML', () => {
    const pdf = extractFirstPdfUrl('<a href="https://giwmscdnone.gov.np/media/fare.pdf">PDF</a>');
    expect(pdf).toBe('https://giwmscdnone.gov.np/media/fare.pdf');
  });
});

describe('DoTM snapshot and formula stats', () => {
  it('bundles the verified 280 passenger routes and 47 cargo routes', () => {
    expect(DOTM_SNAPSHOT_PASSENGER_ROUTES).toHaveLength(280);
    expect(DOTM_SNAPSHOT_CARGO_ROUTES).toHaveLength(47);
    const stats = computeDotmFormulaStats(
      DOTM_SNAPSHOT_PASSENGER_ROUTES,
      DOTM_SNAPSHOT_CARGO_ROUTES.length,
    );
    expect(stats.normalRatePerKmMinPaisa).toBeGreaterThan(300);
    expect(stats.normalRatePerKmMaxPaisa).toBeLessThan(650);
    expect(stats.deluxeMultiplierPercent).toBe(120);
    expect(stats.superDeluxeMultiplierPercent).toBe(144);
  });
});

describe('quoteDotmFare', () => {
  const formula = computeDotmFormulaStats(
    DOTM_SNAPSHOT_PASSENGER_ROUTES,
    DOTM_SNAPSHOT_CARGO_ROUTES.length,
  );
  const sampleRoute = parseDotmRatesHtml(SAMPLE_HTML).passengerRoutes[0];

  it('uses Kathmandu Valley slab automatically for short trips', () => {
    const quote = quoteDotmFare({
      distanceMetres: 8_000,
      tier: 'STUDENT',
      busClass: 'DELUXE',
      mode: 'AUTO',
      route: null,
      formula,
      quotedFarePaisa: 2_500,
    });
    expect(quote.mode).toBe('VALLEY_SLAB');
    expect(quote.busClass).toBe('NORMAL');
    expect(quote.regularFarePaisa).toBe(3_300);
    expect(quote.officialFarePaisa).toBe(1_800);
    expect(quote.differencePaisa).toBe(700);
    expect(quote.verdict).toBe('OVERCHARGED');
  });

  it('uses exact DoTM route fare and detects fair quote', () => {
    const quote = quoteDotmFare({
      distanceMetres: 200_000,
      tier: 'REGULAR',
      busClass: 'DELUXE',
      mode: 'ROUTE',
      route: sampleRoute,
      formula,
      quotedFarePaisa: 82_300,
    });
    expect(quote.mode).toBe('INTER_PROVINCE_ROUTE');
    expect(quote.isProrated).toBe(false);
    expect(quote.officialFarePaisa).toBe(82_300);
    expect(quote.verdict).toBe('FAIR');
  });

  it('prorates partial GPS hop along a selected inter-province route', () => {
    const quote = quoteDotmFare({
      distanceMetres: 100_000,
      tier: 'REGULAR',
      busClass: 'NORMAL',
      mode: 'ROUTE',
      route: sampleRoute,
      formula,
      quotedFarePaisa: 30_000,
    });
    expect(quote.isProrated).toBe(true);
    expect(quote.officialFarePaisa).toBe(34_300);
    expect(quote.differencePaisa).toBe(-4_300);
    expect(quote.verdict).toBe('UNDERCHARGED');
  });

  it('uses per-km formula estimate beyond Valley range when no route is selected', () => {
    const quote = quoteDotmFare({
      distanceMetres: 100_000,
      tier: 'REGULAR',
      busClass: 'SUPER_DELUXE',
      mode: 'AUTO',
      route: null,
      formula,
      quotedFarePaisa: null,
    });
    expect(quote.mode).toBe('FORMULA_ESTIMATE');
    expect(quote.classMultiplierPercent).toBe(144);
    expect(quote.officialFarePaisa).toBeGreaterThan(quote.baseFarePaisa - 1);
    expect(quote.verdict).toBe('UNQUOTED');
  });
});
