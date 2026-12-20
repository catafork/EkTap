import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ChevronLeft, ChevronRight, Nfc, RotateCcw } from 'lucide-react';
import type { Tier } from '../../shared/cardRecord';
import { straightLineMetres } from '../../shared/distance';
import type { Point } from '../../shared/distance';
import { KATHMANDU_VALLEY_DIESEL_PETROL, passengerFarePaisa } from '../../shared/fares';
import { splitFare } from '../../shared/split';
import { Button } from '@/components/Button';
import { DEMO_ROUTE_STOPS } from '@/demoRoute';
import type { DemoStop } from '@/demoRoute';
import { useLocale } from '@/i18n/lang';
import { cn } from '@/lib/utils';

const FARES = KATHMANDU_VALLEY_DIESEL_PETROL;

/** How much the demo's fares are above the real ones, so a short drag still moves the price. */
const DEMO_MARKUP_PERCENT = 8;

/** Where a distance falls among the fare bands: the band's end, and how far through it. */
function bandOf(metres: number) {
  const band = FARES.slabs.findIndex((slab) => metres <= slab.upToKm * 1000);
  if (band === -1) return { endMetres: null, through: 1 };
  const start = band === 0 ? 0 : FARES.slabs[band - 1].upToKm * 1000;
  const endMetres = FARES.slabs[band].upToKm * 1000;
  return { endMetres, through: (metres - start) / (endMetres - start) };
}

/**
 * The demo's fare, never charged anywhere: the real fare, rising smoothly through
 * each band towards the next band's fare, plus DEMO_MARKUP_PERCENT, to a whole rupee.
 * It shows the price moving with every few hundred metres; a real bus charges the
 * fare table as it is.
 */
function demoFarePaisa(tier: Tier, metres: number): number {
  const now = passengerFarePaisa(FARES, tier, metres);
  const { endMetres, through } = bandOf(metres);
  const next = endMetres === null ? now : passengerFarePaisa(FARES, tier, endMetres + 1);
  const rising = now + (next - now) * through;
  return Math.round((rising * (100 + DEMO_MARKUP_PERCENT)) / 100 / 100) * 100;
}

/** The demo cards, as the server's demo data tops them up. */
const CARDS: readonly { uid: string; tier: Tier; balancePaisa: number }[] = [
  { uid: '0001', tier: 'REGULAR', balancePaisa: 20_000 },
  { uid: '0002', tier: 'STUDENT', balancePaisa: 15_000 },
  { uid: '0003', tier: 'SENIOR', balancePaisa: 3_000 },
];

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

type Rider = {
  uid: string;
  tier: Tier;
  balancePaisa: number;
  /** The odometer and the place when the card tapped on; null when not riding. */
  on: { odometer: number; point: Point } | null;
};
type Ride = { uid: string; tier: Tier; from: Point; to: Point; metres: number; farePaisa: number };

/** Moves shorter than this are a hand shaking, not the bus driving, as on a phone's GPS. */
const MIN_STEP_METRES = 5;
/** Within this of a stop, the bus is at it. */
const AT_STOP_METRES = 150;

const BUS_ICON =
  '<div class="ride-demo-bus" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg></div>';

/**
 * A ride on a map, to show how EkTap charges by distance. Drag the bus anywhere,
 * tap a card on and off, and the fare follows the distance the bus drove, from the
 * same fare table and split a bus uses. Nothing here touches a real card or the
 * ledger; `onMove` hears where the bus is, for a page that passes it on.
 */
export function RideDemo({
  plate,
  ownerPercent,
  reversed = false,
  onMove,
  className,
}: {
  plate: string;
  ownerPercent: number;
  reversed?: boolean;
  onMove?: (point: Point, odometerMetres: number) => void;
  className?: string;
}) {
  const { lang, t, money, distance, tierName } = useLocale();
  const stops = useMemo(
    () => (reversed ? [...DEMO_ROUTE_STOPS].reverse() : [...DEMO_ROUTE_STOPS]),
    [reversed],
  );
  const start: Point = { lat: stops[0].lat, lng: stops[0].lng };

  const [bus, setBus] = useState<{ point: Point; odometer: number }>({ point: start, odometer: 0 });
  const [riders, setRiders] = useState<Rider[]>(() => CARDS.map((card) => ({ ...card, on: null })));
  const [rides, setRides] = useState<Ride[]>([]);
  const [refused, setRefused] = useState<string | null>(null);

  const mapBox = useRef<HTMLDivElement>(null);
  const marker = useRef<L.Marker | null>(null);
  const trail = useRef<L.Polyline | null>(null);
  const boarded = useRef<L.LayerGroup | null>(null);
  /** Read inside the map's own handlers, which are made once. */
  const latest = useRef({ bus, onMove });
  latest.current = { bus, onMove };

  const stopName = (stop: DemoStop) => (lang === 'ne' ? stop.nameNe : stop.name);
  /** The closest stop to a point, and how far it is. */
  const nearest = (point: Point) =>
    stops
      .map((stop, index) => ({ stop, index, metres: straightLineMetres(point, stop) }))
      .reduce((best, one) => (one.metres < best.metres ? one : best));
  const placeOf = (point: Point) => stopName(nearest(point).stop);
  const here = nearest(bus.point);
  const fareFor = (rider: Rider) =>
    rider.on === null ? 0 : demoFarePaisa(rider.tier, bus.odometer - rider.on.odometer);

  /** Drive the bus to a point, the odometer counting the straight line there. */
  function driveTo(point: Point) {
    const now = latest.current.bus;
    const step = straightLineMetres(now.point, point);
    if (step < MIN_STEP_METRES) return;
    const next = { point, odometer: Math.round(now.odometer + step) };
    latest.current.bus = next;
    setBus(next);
    trail.current?.addLatLng([point.lat, point.lng]);
    latest.current.onMove?.(point, next.odometer);
  }

  // The map, once.
  useEffect(() => {
    if (mapBox.current === null) return;
    const created = L.map(mapBox.current, {
      zoomControl: false,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    created.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomright' }).addTo(created);
    L.tileLayer(TILES, { attribution: TILE_CREDIT, maxZoom: 19 }).addTo(created);
    const road = stops.map((stop) => L.latLng(stop.lat, stop.lng));
    L.polyline(road, { color: '#2fa678', weight: 5, opacity: 0.35, lineCap: 'round' }).addTo(created);
    trail.current = L.polyline([road[0]], { color: '#2fa678', weight: 5, lineCap: 'round' }).addTo(created);
    boarded.current = L.layerGroup().addTo(created);
    stops.forEach((stop, i) => {
      L.circleMarker([stop.lat, stop.lng], {
        radius: i === 0 || i === stops.length - 1 ? 6 : 4.5,
        color: '#2fa678',
        weight: 2.5,
        fillColor: '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip(lang === 'ne' ? stop.nameNe : stop.name, {
          direction: 'top',
          offset: [0, -6],
          className: 'ride-demo-stop',
          permanent: i === 0 || i === stops.length - 1,
        })
        .addTo(created);
    });
    created.fitBounds(L.latLngBounds(road), { padding: [36, 36] });

    const dragged = L.marker(road[0], {
      draggable: true,
      keyboard: false,
      zIndexOffset: 1000,
      icon: L.divIcon({ className: '', iconSize: [44, 44], iconAnchor: [22, 22], html: BUS_ICON }),
    }).addTo(created);
    dragged.on('drag', () => {
      const { lat, lng } = dragged.getLatLng();
      driveTo({ lat, lng });
    });
    marker.current = dragged;
    return () => {
      created.remove();
    };
    // The stops and the language of their names are fixed for one map.
  }, [stops, lang]);

  // The bus where it is now, and where each rider got on.
  useEffect(() => {
    marker.current?.setLatLng([bus.point.lat, bus.point.lng]);
    boarded.current?.clearLayers();
    for (const rider of riders) {
      if (rider.on === null) continue;
      L.circleMarker([rider.on.point.lat, rider.on.point.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: '#2fa678',
        fillOpacity: 1,
      }).addTo(boarded.current as L.LayerGroup);
    }
  }, [bus, riders]);

  /** On to the next stop or back to the one before, from the closest one. */
  function toStop(step: 1 | -1) {
    const index = Math.min(stops.length - 1, Math.max(0, here.index + step));
    driveTo({ lat: stops[index].lat, lng: stops[index].lng });
  }

  function tap(uid: string) {
    setRefused(null);
    const rider = riders.find((one) => one.uid === uid) as Rider;
    if (rider.on === null) {
      // As on a bus: a card must hold the smallest fare to get on.
      if (rider.balancePaisa < demoFarePaisa(rider.tier, 0)) {
        setRefused(uid);
        return;
      }
      const on = { odometer: bus.odometer, point: bus.point };
      setRiders(riders.map((one) => (one.uid === uid ? { ...one, on } : one)));
      return;
    }
    const farePaisa = fareFor(rider);
    const metres = bus.odometer - rider.on.odometer;
    setRides([{ uid, tier: rider.tier, from: rider.on.point, to: bus.point, metres, farePaisa }, ...rides]);
    setRiders(
      riders.map((one) =>
        one.uid === uid ? { ...one, on: null, balancePaisa: one.balancePaisa - farePaisa } : one,
      ),
    );
  }

  function reset() {
    const fresh = { point: start, odometer: 0 };
    latest.current.bus = fresh;
    setBus(fresh);
    trail.current?.setLatLngs([[start.lat, start.lng]]);
    setRiders(CARDS.map((card) => ({ ...card, on: null })));
    setRides([]);
    setRefused(null);
  }

  const takenPaisa = rides.reduce((sum, ride) => sum + ride.farePaisa, 0);
  const { ownerPaisa, driverPaisa } = splitFare(takenPaisa, { ownerPercent, dailyFuelPaisa: 0 }, 0);

  return (
    <div className={cn('overflow-hidden rounded-3xl border bg-card shadow-xl shadow-black/5', className)}>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="relative isolate">
          <div
            ref={mapBox}
            role="img"
            aria-label={t(
              'Map of the route. Drag the bus anywhere, or use the stop buttons.',
              'बाटोको नक्सा। बसलाई जहाँसुकै तान्नुहोस्, वा बिसौनीका बटन थिच्नुहोस्।',
            )}
            className="ride-demo-map h-80 w-full bg-muted sm:h-[28rem] lg:h-full lg:min-h-[32rem]"
          />
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[500] flex justify-between gap-2">
            <div className="pointer-events-auto rounded-xl border bg-card/95 px-3 py-2 shadow-sm backdrop-blur">
              <p className="font-mono text-xs text-muted-foreground">{plate}</p>
              <p className="text-sm font-medium">
                {here.metres <= AT_STOP_METRES
                  ? t(`At ${stopName(here.stop)}`, `${stopName(here.stop)} मा`)
                  : t(`Near ${stopName(here.stop)}`, `${stopName(here.stop)} नजिक`)}
                <span className="text-muted-foreground">
                  {' · '}
                  {t(`${distance(bus.odometer)} driven`, `${distance(bus.odometer)} गुडेको`)}
                </span>
              </p>
            </div>
            <div className="pointer-events-auto flex gap-1 rounded-xl border bg-card/95 p-1 shadow-sm backdrop-blur">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('Back one stop', 'एक बिसौनी पछाडि')}
                onClick={() => toStop(-1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('On to the next stop', 'अर्को बिसौनीमा')}
                onClick={() => toStop(1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
          <p className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-lg bg-card/95 px-2.5 py-1.5 text-xs text-muted-foreground shadow-sm">
            {t('Drag the bus anywhere', 'बसलाई जहाँसुकै तान्नुहोस्')}
          </p>
        </div>

        <div className="flex flex-col gap-5 border-t p-5 lg:border-t-0 lg:border-l">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-semibold">{t('Cards on this bus', 'यो बसका कार्ड')}</h3>
            <Button variant="ghost" size="icon" aria-label={t('Start again', 'फेरि सुरु गर्नुहोस्')} onClick={reset}>
              <RotateCcw />
            </Button>
          </div>

          <ul className="space-y-2">
            {riders.map((rider) => {
              const riding = rider.on !== null;
              return (
                <li
                  key={rider.uid}
                  className={cn(
                    'rounded-2xl border p-3 transition-colors',
                    riding ? 'border-primary/40 bg-accent/60' : 'bg-background/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {tierName(rider.tier)}
                        <span className="ml-2 font-mono text-xs whitespace-nowrap text-muted-foreground">
                          ··· {rider.uid}
                        </span>
                      </p>
                      <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
                        {t('Balance', 'ब्यालेन्स')} {money(rider.balancePaisa)}
                      </p>
                    </div>
                    <Button variant={riding ? 'default' : 'secondary'} onClick={() => tap(rider.uid)}>
                      <Nfc />
                      {riding ? t('Tap off', 'ट्याप अफ') : t('Tap on', 'ट्याप अन')}
                    </Button>
                  </div>
                  {rider.on !== null && (
                    <RidingFare
                      from={placeOf(rider.on.point)}
                      metres={bus.odometer - rider.on.odometer}
                      tier={rider.tier}
                    />
                  )}
                  {refused === rider.uid && (
                    <p role="alert" className="mt-2 text-sm text-destructive">
                      {t('Not enough on the card for the smallest fare.', 'सबैभन्दा सानो भाडाका लागि कार्डमा रकम पुग्दैन।')}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="mt-auto space-y-3">
            {rides.length > 0 && (
              <ul aria-live="polite" className="divide-y text-sm">
                {rides.slice(0, 3).map((ride, index) => (
                  <li key={rides.length - index} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0 truncate text-muted-foreground">
                      {placeOf(ride.from)} → {placeOf(ride.to)} · {distance(ride.metres)}
                    </span>
                    <span className="font-medium tabular-nums">-{money(ride.farePaisa)}</span>
                  </li>
                ))}
              </ul>
            )}
            <dl className="grid grid-cols-3 gap-2 rounded-2xl bg-muted p-3 text-sm">
              <div>
                <dt className="text-muted-foreground">{t('Taken', 'लिइएको')}</dt>
                <dd className="font-medium tabular-nums">{money(takenPaisa)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t(`Owner ${ownerPercent}%`, `मालिक ${ownerPercent}%`)}</dt>
                <dd className="font-medium tabular-nums">{money(ownerPaisa)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t(`Driver ${100 - ownerPercent}%`, `चालक ${100 - ownerPercent}%`)}</dt>
                <dd className="font-medium tabular-nums">{money(driverPaisa)}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              {t(
                `Demo fares: the 2026 valley fares plus ${DEMO_MARKUP_PERCENT}%, rising as the bus moves. No real card is charged here.`,
                `नमुना भाडा: २०२६ को उपत्यका भाडामा ${DEMO_MARKUP_PERCENT}% थप, बस चल्दै जाँदा बढ्छ। यहाँ कुनै वास्तविक कार्डबाट रकम काटिँदैन।`,
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** What a rider owes now, and what it rises to by the end of this fare band. */
function RidingFare({ from, metres, tier }: { from: string; metres: number; tier: Tier }) {
  const { t, money, distance } = useLocale();
  const fare = demoFarePaisa(tier, metres);
  const { endMetres, through } = bandOf(metres);
  return (
    <div className="mt-2 space-y-1.5 text-sm">
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">
          {t(`From ${from}`, `${from} बाट`)} · {distance(metres)}
        </span>
        <span key={fare} className="animate-fade font-display text-xl font-semibold tabular-nums">
          {money(fare)}
        </span>
      </p>
      <div
        role="progressbar"
        aria-label={t('Distance through this fare band', 'यो भाडा खण्डमा पार गरेको दूरी')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(through * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-200"
          style={{ width: `${Math.min(100, through * 100)}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {endMetres === null
          ? t('The top fare: it goes no higher.', 'सबैभन्दा माथिको भाडा: यो भन्दा बढ्दैन।')
          : t(
              `Rises to ${money(demoFarePaisa(tier, endMetres))} by ${distance(endMetres)}`,
              `${distance(endMetres)} सम्ममा ${money(demoFarePaisa(tier, endMetres))} पुग्छ`,
            )}
      </p>
    </div>
  );
}
