import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  DotmDirectionsResponse,
  DotmLocationResponse,
  DotmQuoteResponse,
  DotmRatesResponse,
} from '../shared/api.js';
import { createDotmService, dotmRouter } from './dotm.js';
import { answerError, answerNoRoute } from './errors.js';

const MOCK_HTML = `
<html>
<body>
  <a href="/content/68/fares-effective-from-20830116/">Effective Notice</a>
  <script>
    var passengerData = [
      {id:1,origin:"Kathmandu",destination:"Pokhara",route:"Kathmandu-Pokhara",distance:"200",oldfare:"700",normalfare:"686",deluxefare:"823",superdeluxefare:"988",}
    ];
    var cargoData = [
      {id:"1",origin:"Birgunj",destination:"Kathmandu",teraikm:"128",hillykm:"146",maxfarerate:"38765",}
    ];
  </script>
</body>
</html>
`;

const servers: Server[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startServer(service = createDotmService()) {
  const app = express();
  app.use('/api/dotm', dotmRouter(service));
  app.use(answerNoRoute);
  app.use(answerError);
  let server!: Server;
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://localhost:${port}`;
}

describe('createDotmService', () => {
  it('fetches live, serves cache, honors refresh cooldown, and falls back to cache on error', async () => {
    let clock = 1_700_000_000_000;
    let calls = 0;
    let failNext = false;

    const service = createDotmService({
      now: () => clock,
      cacheTtlMs: 600_000,
      minRefreshMs: 60_000,
      fetchImpl: async (input) => {
        const url = String(input);
        calls += 1;
        if (failNext) {
          throw new Error('network down');
        }
        if (url.includes('/content/68/')) {
          return new Response('<a href="https://giwmscdnone.gov.np/fare.pdf">PDF</a>', { status: 200 });
        }
        return new Response(MOCK_HTML, { status: 200 });
      },
    });

    const first = await service.getRates(false);
    expect(first.source).toBe('LIVE');
    expect(first.passengerRoutes).toHaveLength(1);
    expect(first.effectiveNotice?.pdfUrl).toBe('https://giwmscdnone.gov.np/fare.pdf');
    expect(calls).toBe(2);

    const second = await service.getRates(false);
    expect(second.source).toBe('CACHE');
    expect(calls).toBe(2);

    const cooldown = await service.getRates(true);
    expect(cooldown.source).toBe('CACHE');
    expect(calls).toBe(2);

    clock += 61_000;
    failNext = true;
    const fallback = await service.getRates(true);
    expect(fallback.source).toBe('CACHE');
    expect(fallback.passengerRoutes).toHaveLength(1);
    expect(calls).toBe(3);
  });

  it('falls back to bundled snapshot when cold fetch fails', async () => {
    const service = createDotmService({
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });

    const payload = await service.getRates(false);
    expect(payload.source).toBe('SNAPSHOT');
    expect(payload.passengerRoutes).toHaveLength(280);
    expect(payload.cargoRoutes).toHaveLength(47);
  });
});

describe('dotmRouter', () => {
  it('serves live rates and quotes with route, GPS, and error validation', async () => {
    const service = createDotmService({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('/content/68/')) {
          return new Response('<a href="https://giwmscdnone.gov.np/fare.pdf">PDF</a>', { status: 200 });
        }
        return new Response(MOCK_HTML, { status: 200 });
      },
    });
    const baseUrl = await startServer(service);

    const ratesRes = await fetch(`${baseUrl}/api/dotm/rates`);
    expect(ratesRes.status).toBe(200);
    const rates = (await ratesRes.json()) as DotmRatesResponse;
    expect(rates.source).toBe('LIVE');
    expect(rates.checksum).toHaveLength(16);

    const quoteRes = await fetch(
      `${baseUrl}/api/dotm/quote?routeId=1&busClass=DELUXE&tier=STUDENT&quotedRupees=500`,
    );
    expect(quoteRes.status).toBe(200);
    const quote = (await quoteRes.json()) as DotmQuoteResponse;
    expect(quote.distanceSource).toBe('ROUTE_FULL');
    expect(quote.regularFarePaisa).toBe(82_300);
    expect(quote.officialFarePaisa).toBe(45_300);
    expect(quote.verdict).toBe('OVERCHARGED');
    expect(quote.differencePaisa).toBe(4_700);

    const gpsRes = await fetch(
      `${baseUrl}/api/dotm/quote?originLat=27.6934&originLng=85.2811&destLat=27.6788&destLng=85.3496`,
    );
    expect(gpsRes.status).toBe(200);
    const gpsQuote = (await gpsRes.json()) as DotmQuoteResponse;
    expect(gpsQuote.distanceSource).toBe('GPS_ESTIMATE');
    expect(gpsQuote.mode).toBe('VALLEY_SLAB');
    expect(gpsQuote.distanceMetres).toBeGreaterThan(7_000);

    expect((await fetch(`${baseUrl}/api/dotm/quote`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/dotm/quote?originLat=27.7`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/dotm/quote?distanceKm=10&busClass=VIP`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/dotm/quote?distanceKm=10&tier=ALIEN`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/dotm/quote?routeId=999`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/dotm/location?lat=26.66`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/dotm/directions?fromLat=26.66`)).status).toBe(400);
  });

  it('reverse geocodes location and computes road distance with caching and fallback', async () => {
    let clock = 1_700_000_000_000;
    let calls = 0;
    const service = createDotmService({
      now: () => clock,
      osmMinIntervalMs: 1100,
      fetchImpl: async (input) => {
        const url = String(input);
        calls += 1;
        if (url.includes('nominatim.openstreetmap.org')) {
          return new Response(
            JSON.stringify({
              display_name: 'Itahari, Sunsari, Koshi Province, Nepal',
              address: { city: 'Itahari', county: 'Sunsari' },
            }),
            { status: 200 },
          );
        }
        if (url.includes('router.project-osrm.org')) {
          return new Response(
            JSON.stringify({ routes: [{ distance: 78400, duration: 5400 }] }),
            { status: 200 },
          );
        }
        return new Response('', { status: 404 });
      },
    });
    const baseUrl = await startServer(service);

    const loc1 = (await (
      await fetch(`${baseUrl}/api/dotm/location?lat=26.6667&lng=87.2833`)
    ).json()) as DotmLocationResponse;
    expect(loc1.source).toBe('NOMINATIM');
    expect(loc1.city).toBe('Itahari');
    expect(loc1.nearestHubCity).toBe('Itahari');

    const locCached = (await (
      await fetch(`${baseUrl}/api/dotm/location?lat=26.6669&lng=87.2831`)
    ).json()) as DotmLocationResponse;
    expect(locCached.source).toBe('CACHE');
    expect(calls).toBe(1);

    const locThrottled = (await (
      await fetch(`${baseUrl}/api/dotm/location?lat=27.7017&lng=85.3206`)
    ).json()) as DotmLocationResponse;
    expect(locThrottled.source).toBe('FALLBACK');
    expect(locThrottled.nearestHubCity).toBe('Kathmandu');
    expect(calls).toBe(1);

    const dir1 = (await (
      await fetch(
        `${baseUrl}/api/dotm/directions?fromLat=26.6667&fromLng=87.2833&toLat=26.5333&toLng=86.75`,
      )
    ).json()) as DotmDirectionsResponse;
    expect(dir1.source).toBe('OSRM');
    expect(dir1.distanceMetres).toBe(78400);
    expect(dir1.durationSeconds).toBe(5400);

    clock += 1200;
    const dirCached = (await (
      await fetch(
        `${baseUrl}/api/dotm/directions?fromLat=26.6667&fromLng=87.2833&toLat=26.5333&toLng=86.75`,
      )
    ).json()) as DotmDirectionsResponse;
    expect(dirCached.source).toBe('CACHE');
    expect(calls).toBe(2);
  });
});
