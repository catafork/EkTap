// Demo backend for EkTap Conductor. No dependencies: `node android/demo/mock-server.mjs`
// Then `adb reverse tcp:3001 tcp:3001` and sign in on the phone with any device code (DEMO01 is the documented one).
//
// Any NFC card the phone has never seen gets registered on its first tap, in this order:
//   1st new card: regular,  Rs 200
//   2nd new card: student,  Rs 150 (45% off)
//   3rd new card: senior,   Rs 30  (low balance warning)
//   4th new card: blocked
//   5th and later: not registered (rejected)
import http from 'node:http';

// Same port and /api prefix as the real API (server/config.ts), so the app's default address works.
const PORT = 3001;

const buses = [
  { id: 'bus-1', plate: 'Ba 2 Kha 4567', routeName: 'Kalanki – Ratnapark (Ring Road)', operatorName: 'Sajha Yatayat' },
  { id: 'bus-2', plate: 'Ba 3 Kha 1290', routeName: 'Kalanki – Ratnapark (Ring Road)', operatorName: 'Sajha Yatayat' },
];

const stops = [
  ['Kalanki', 'कलंकी', 27.6934, 85.2811],
  ['Balkhu', 'बल्खु', 27.6845, 85.2966],
  ['Ekantakuna', 'एकान्तकुना', 27.6683, 85.3077],
  ['Satdobato', 'सातदोबाटो', 27.6589, 85.3243],
  ['Gwarko', 'ग्वार्को', 27.6669, 85.333],
  ['Koteshwor', 'कोटेश्वर', 27.6788, 85.3496],
  ['Tinkune', 'तीनकुने', 27.6866, 85.3466],
  ['New Baneshwor', 'नयाँ बानेश्वर', 27.6889, 85.336],
  ['Maitighar', 'माइतीघर', 27.6946, 85.32],
  ['Ratnapark', 'रत्नपार्क', 27.7056, 85.3149],
];

function haversineKm(a, b) {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(h));
}

let km = 0;
const route = {
  id: 'route-1',
  name: 'Kalanki – Ratnapark (Ring Road)',
  stops: stops.map(([name, nameNe, lat, lng], i) => {
    if (i > 0) km += haversineKm([stops[i - 1][2], stops[i - 1][3]], [lat, lng]);
    return { id: `stop-${i + 1}`, seq: i + 1, name, nameNe, lat, lng, kmFromStart: Math.round(km * 100) / 100 };
  }),
};

const fareTable = {
  slabs: [
    { upToKm: 5, farePaisa: 2000 },
    { upToKm: 10, farePaisa: 2500 },
    { upToKm: 15, farePaisa: 3000 },
    { upToKm: 20, farePaisa: 3500 },
    { upToKm: 25, farePaisa: 4000 },
    { upToKm: 30, farePaisa: 4500 },
    { upToKm: 35, farePaisa: 5000 },
  ],
  studentDiscountPct: 45,
  seniorDiscountPct: 50,
};
const rules = { negativeLimitPaisa: 5000, offlineRideCapPerDay: 4, debounceSeconds: 5 };

const NEW_CARD_PLAN = [
  { passengerType: 'regular', passengerName: 'Sita Sharma', balancePaisa: 20000, blocked: false },
  { passengerType: 'student', passengerName: 'Aarav Thapa', balancePaisa: 15000, blocked: false },
  { passengerType: 'senior', passengerName: 'Hari Prasad', balancePaisa: 3000, blocked: false },
  { passengerType: 'regular', passengerName: 'Blocked card', balancePaisa: 5000, blocked: true },
];
const cards = new Map(); // uid -> CardDto
const unregistered = new Set();
const seenEvents = new Set();

function cardFor(uid) {
  if (cards.has(uid)) return cards.get(uid);
  if (unregistered.has(uid)) return null;
  const plan = NEW_CARD_PLAN[cards.size];
  if (!plan) {
    unregistered.add(uid);
    console.log(`card ${uid}: not registered`);
    return null;
  }
  const card = { uid, ...plan, updatedAt: new Date().toISOString() };
  cards.set(uid, card);
  console.log(`card ${uid}: registered as ${plan.passengerType}${plan.blocked ? ' (blocked)' : ''}, Rs ${plan.balancePaisa / 100}`);
  return card;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname.replace(/^\/api/, '');
  console.log(`${req.method} ${url.pathname}${url.search}`);
  const authed = req.headers.authorization === 'Bearer demo-token';

  if (req.method === 'GET' && path === '/auth/buses') {
    return send(res, 200, url.searchParams.get('code') ? buses : []);
  }
  if (req.method === 'POST' && path === '/auth/device') {
    const body = await readJson(req);
    const bus = buses.find((b) => b.id === body.busId);
    if (!body.code || !bus) return send(res, 401, { error: 'Unknown device code' });
    console.log(`shift started by ${body.conductorName} on ${bus.plate}`);
    return send(res, 200, { token: 'demo-token', deviceId: 'device-demo', bus: { id: bus.id, plate: bus.plate, routeName: bus.routeName } });
  }
  if (!authed) return send(res, 401, { error: 'Missing or bad token' });

  if (req.method === 'GET' && path.startsWith('/sync/card/')) {
    const card = cardFor(decodeURIComponent(path.slice('/sync/card/'.length)));
    return card ? send(res, 200, card) : send(res, 404, { error: 'Card not registered' });
  }
  if (req.method === 'GET' && path === '/sync/state') {
    return send(res, 200, {
      serverTime: new Date().toISOString(),
      bus: { id: buses[0].id, plate: buses[0].plate, operatorName: buses[0].operatorName },
      route,
      fareTable,
      rules,
      cards: [...cards.values()],
    });
  }
  if (req.method === 'POST' && path === '/sync/events') {
    const { events = [] } = await readJson(req);
    const results = events.map((e) => {
      if (!seenEvents.has(e.clientId)) {
        seenEvents.add(e.clientId);
        const card = cards.get(e.cardUid);
        if (card && e.fare) {
          card.balancePaisa -= e.fare;
          card.updatedAt = new Date().toISOString();
        }
        console.log(`  ${e.type} ${e.cardUid} at ${e.odometerKm.toFixed(2)} km${e.fare ? `, fare Rs ${e.fare / 100}` : ''}`);
      }
      return { clientId: e.clientId, status: 'ok', serverFare: e.fare ?? undefined };
    });
    return send(res, 200, { results, staleClosed: 0 });
  }
  send(res, 404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`EkTap demo backend on http://127.0.0.1:${PORT}/api (any device code, route ${route.stops.at(-1).kmFromStart} km)`);
});
