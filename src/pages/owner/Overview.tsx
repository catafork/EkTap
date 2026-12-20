import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, MapPinned } from 'lucide-react';
import type { Figures, OwnerOperator, OwnerSummary } from '../../../shared/api';
import { addDays, nepalDay } from '../../../shared/nepalTime';
import { listOf, useApi, useLoad } from '@/api';
import { BarChart } from '@/components/BarChart';
import {
  Board,
  Cell,
  Empty,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
  Plate,
  Select,
  Stat,
  Stats,
  Table,
} from '@/components/kit';
import { useLocale } from '@/i18n/lang';

const RANGES = [
  [1, 'Today', 'आज'],
  [7, 'Last 7 days', 'पछिल्ला ७ दिन'],
  [14, 'Last 14 days', 'पछिल्ला १४ दिन'],
  [30, 'Last 30 days', 'पछिल्ला ३० दिन'],
  [90, 'Last 90 days', 'पछिल्ला ९० दिन'],
] as const;

const loadOperators = () => listOf<OwnerOperator>('/owner/operators');

function Ranking({
  title,
  heading,
  rows,
  isPlate = false,
}: {
  title: string;
  /** What the names are. */
  heading: string;
  rows: ({ id: string; name: string } & Figures)[];
  /** The names are number plates. */
  isPlate?: boolean;
}) {
  const { t, money, number } = useLocale();
  return (
    <Panel title={title}>
      {rows.length === 0 ? (
        <Empty>{t('No paid trips in these days.', 'यी दिनमा भाडा तिरेको यात्रा छैन।')}</Empty>
      ) : (
        <Table
          numeric={[1, 2, 3]}
          head={[
            heading,
            t('Trips', 'यात्रा'),
            t('Fares', 'भाडा'),
            t('Your share', 'तपाईंको हिस्सा'),
          ]}
        >
          {rows.map((row) => (
            <tr key={row.id}>
              <Cell className="font-semibold">
                {isPlate ? <Plate>{row.name}</Plate> : row.name}
              </Cell>
              <Cell>{number(row.trips)}</Cell>
              <Cell>{money(row.earningsPaisa)}</Cell>
              <Cell className="font-bold">{money(row.ownerPaisa)}</Cell>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

/** What today has brought so far, under the figure for all the days. */
function Today({ figures }: { figures: Figures }) {
  const { t, money, count } = useLocale();
  if (figures.trips === 0) {
    return <p>{t('No paid trips yet today.', 'आज अहिलेसम्म भाडा तिरेको यात्रा छैन।')}</p>;
  }
  return (
    <p>
      {t('Today so far:', 'आज अहिलेसम्म:')}{' '}
      <strong className="text-foreground tabular-nums">{money(figures.ownerPaisa)}</strong>{' '}
      {t('from', '·')} {count(figures.trips, 'trip', 'यात्रा')}
    </p>
  );
}

export function Overview() {
  const { lang, t, money, number, count, dateTime, dayOf } = useLocale();
  const [days, setDays] = useState(14);
  const today = nepalDay(new Date());
  const {
    data: summary,
    failed,
    reload,
  } = useApi<OwnerSummary>(`/owner/summary?from=${addDays(today, 1 - days)}&to=${today}`);
  const { data: operators } = useLoad(loadOperators);

  if (summary === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  if (operators?.length === 0) {
    return (
      <>
        <PageHeader title={t('Overview', 'सारांश')} />
        <Notice>
          {t(
            'No bus company is set up for this account yet. EkTap’s admin adds it. Then you add your buses and drivers here.',
            'यो खातामा अझै बस कम्पनी सेटअप भएको छैन। EkTap को एडमिनले थपिदिन्छन्। त्यसपछि तपाईं यहाँ आफ्ना बस र चालक थप्न सक्नुहुन्छ।',
          )}
        </Notice>
      </>
    );
  }
  const { totals } = summary;
  const pending = operators?.filter((operator) => operator.status === 'PENDING') ?? [];
  const lastDay = summary.byDay.at(-1);
  const [, rangeEn, rangeNe] = RANGES.find(([value]) => value === days) ?? RANGES[0];
  return (
    <>
      <PageHeader
        title={t('Overview', 'सारांश')}
        actions={
          <Select
            aria-label={t('Days', 'दिनहरू')}
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="w-44"
          >
            {RANGES.map(([value, en, ne]) => (
              <option key={value} value={value}>
                {t(en, ne)}
              </option>
            ))}
          </Select>
        }
      />

      <Link
        to="/owner/demo"
        className="flex items-center gap-4 rounded-2xl border bg-card p-4 transition-colors hover:bg-secondary"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <MapPinned className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{t('Move a bus on the map', 'नक्सामा बस सार्नुहोस्')}</span>
          <span className="block text-sm text-muted-foreground">
            {t(
              'Pick a bus, drag it, and watch the fares change with the distance.',
              'बस छान्नुहोस्, तान्नुहोस्, र दूरीअनुसार भाडा बदलिएको हेर्नुहोस्।',
            )}
          </span>
        </span>
        <ChevronRight className="size-5 text-muted-foreground" />
      </Link>

      {failed && <LoadFailed onRetry={() => void reload()} />}
      {pending.map((operator) => (
        <Notice key={operator.id} tone="warning">
          {t(
            `${operator.name} is waiting for EkTap’s approval. You can add buses and drivers, but drivers cannot start a shift yet.`,
            `${operator.name} लाई EkTap को स्वीकृति बाँकी छ। बस र चालक थप्न सक्नुहुन्छ, तर चालकले अझै काम सुरु गर्न सक्दैनन्।`,
          )}
        </Notice>
      ))}
      {summary.silentPhones.map((phone) => {
        const hours = Math.round(phone.silentMinutes / 60);
        const since = phone.lastSyncAt === null ? '' : dateTime(phone.lastSyncAt);
        return (
          <Notice key={phone.id} tone="warning">
            <Link to="/owner/drivers" className="font-bold underline underline-offset-4">
              {t(`${phone.driver.name}’s phone`, `${phone.driver.name} को फोन`)}
            </Link>{' '}
            {t(
              `on ${phone.vehicle.plate} has been silent for ${count(hours, 'hour', '')}${since && `, since ${since}`}.`,
              `(${phone.vehicle.plate}) ${number(hours)} घण्टादेखि सम्पर्कमा छैन${since && `, पछिल्लो पटक ${since}`}।`,
            )}
            {phone.openTrips > 0 &&
              ` ${t(
                `${count(phone.openTrips, 'passenger', '')} had not tapped out.`,
                `${number(phone.openTrips)} यात्रुले ट्याप अफ गरेका थिएनन्।`,
              )}`}
          </Notice>
        );
      })}

      <Board
        label={`${t('Your share', 'तपाईंको हिस्सा')} · ${lang === 'ne' ? rangeNe : rangeEn}`}
        value={money(totals.ownerPaisa)}
      >
        <p>
          {t(
            `of ${money(totals.earningsPaisa)} in fares`,
            `कुल भाडा ${money(totals.earningsPaisa)} मध्ये`,
          )}
        </p>
        {days > 1 && lastDay && <Today figures={lastDay} />}
      </Board>

      <Stats>
        <Stat label={t('Drivers’ share', 'चालकहरूको हिस्सा')} value={money(totals.driverPaisa)} />
        <Stat
          label={t('Trips', 'यात्रा')}
          value={t(totals.trips.toLocaleString('en-IN'), number(totals.trips))}
          note={count(totals.riders, 'rider', 'यात्रु')}
        />
        <Stat
          label={t('Student and senior discounts', 'विद्यार्थी र ज्येष्ठ नागरिक छुट')}
          value={money(totals.discountPaisa)}
          note={t('Not part of the fares', 'भाडामा जोडिएको छैन')}
        />
      </Stats>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        {days > 1 && (
          <Panel title={t('Your share each day', 'हरेक दिन तपाईंको हिस्सा')}>
            <BarChart
              caption={t('Your share each day', 'हरेक दिन तपाईंको हिस्सा')}
              format={money}
              bars={summary.byDay.map((entry) => ({
                key: entry.day,
                label: dayOf(entry.day),
                value: entry.ownerPaisa,
              }))}
            />
          </Panel>
        )}
        <Panel title={t('Trips by hour', 'घण्टाअनुसार यात्रा')}>
          <BarChart
            caption={t('Trips by hour', 'घण्टाअनुसार यात्रा')}
            format={(trips) => count(trips, 'trip', 'यात्रा')}
            bars={summary.byHour.map((entry) => ({
              key: String(entry.hour),
              label: number(`${String(entry.hour).padStart(2, '0')}:00`),
              value: entry.trips,
            }))}
          />
        </Panel>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Ranking
          title={t('By bus', 'बसअनुसार')}
          heading={t('Bus', 'बस')}
          isPlate
          rows={summary.byVehicle.map(({ plate, ...row }) => ({ ...row, name: plate }))}
        />
        <Ranking
          title={t('By driver', 'चालकअनुसार')}
          heading={t('Driver', 'चालक')}
          rows={summary.byDriver}
        />
      </div>
    </>
  );
}
