import { Link } from 'react-router';
import type { TripRecord } from '../../shared/api';
import { Cell, Plate, Table, Tag, TextLink } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { RideLine } from '@/components/RideLine';
import { useLocale } from '@/i18n/lang';
import type { Lang } from '@/i18n/lang';

const STATUS: Record<TripRecord['status'], [Tone, Record<Lang, string>]> = {
  OPEN: ['info', { en: 'On board', ne: 'यात्रामा' }],
  CLOSED: ['good', { en: 'Completed', ne: 'पूरा भयो' }],
  AUTO_CLOSED: ['warning', { en: 'No tap-off', ne: 'ट्याप अफ भएन' }],
  DISPUTED: ['bad', { en: 'Under review', ne: 'जाँच हुँदैछ' }],
};

export function TripStatus({ status }: { status: TripRecord['status'] }) {
  const { lang } = useLocale();
  const [tone, label] = STATUS[status];
  return <Tag tone={tone}>{label[lang]}</Tag>;
}

type Props = { trips: TripRecord[]; link?: (id: string) => string; showCompany?: boolean };

/** Each trip on three short lines, the fare first: for a screen without room for the table. */
function TripRows({ trips, link, showCompany = false }: Props) {
  const { t, money, distance, dateTime } = useLocale();
  return (
    <ul className="divide-y">
      {trips.map((trip) => {
        const row = (
          <>
            <span className="flex items-center justify-between gap-3">
              <Plate>{trip.vehicle.plate}</Plate>
              {trip.status !== 'CLOSED' && (
                <span className="ml-auto">
                  <TripStatus status={trip.status} />
                </span>
              )}
              {trip.farePaisa !== null && (
                <span className="font-display text-lg leading-6 font-bold tabular-nums">
                  {money(trip.farePaisa)}
                </span>
              )}
            </span>
            {showCompany && (
              <span className="mt-1 block text-sm font-medium">{trip.operator.name}</span>
            )}
            <span className="mt-1 flex justify-between gap-3 text-sm text-muted-foreground">
              <span className="min-w-0 truncate">
                {dateTime(trip.startedAt)} · {trip.driver.name}
              </span>
              <span className="shrink-0 tabular-nums">{distance(trip.distanceMetres)}</span>
            </span>
            {trip.ownerPaisa !== null && trip.driverPaisa !== null && (
              <span className="flex justify-between gap-3 text-sm text-muted-foreground tabular-nums">
                <span>
                  {t('Owner', 'मालिक')} {money(trip.ownerPaisa)}
                </span>
                <span>
                  {t('Driver', 'चालक')} {money(trip.driverPaisa)}
                </span>
              </span>
            )}
          </>
        );
        return (
          <li key={trip.id}>
            {link ? (
              <Link to={link(trip.id)} className="block py-2.5 hover:bg-muted">
                {row}
              </Link>
            ) : (
              <div className="py-2.5">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Trips with how each fare was shared. Give `link` where a trip has a page of its own. */
export function TripTable({ trips, link, showCompany = false }: Props) {
  const { t, money, dateTime } = useLocale();
  const sum = (paisa: number | null) => (paisa === null ? '—' : money(paisa));
  return (
    <div className="@container">
      <div className="@4xl:hidden">
        <TripRows trips={trips} link={link} showCompany={showCompany} />
      </div>
      <div className="@max-4xl:hidden">
        <Table
          numeric={showCompany ? [6, 7, 8] : [5, 6, 7]}
          head={[
            t('Began', 'सुरु'),
            t('Bus', 'बस'),
            ...(showCompany ? [t('Company', 'कम्पनी')] : []),
            t('Driver', 'चालक'),
            t('Ride', 'दूरी'),
            t('Status', 'अवस्था'),
            t('Fare', 'भाडा'),
            t('Owner’s share', 'मालिकको हिस्सा'),
            t('Driver’s share', 'चालकको हिस्सा'),
          ]}
        >
          {trips.map((trip) => (
            <tr key={trip.id}>
              <Cell className="whitespace-nowrap">
                {link ? (
                  <TextLink to={link(trip.id)}>{dateTime(trip.startedAt)}</TextLink>
                ) : (
                  dateTime(trip.startedAt)
                )}
              </Cell>
              <Cell>
                <Plate>{trip.vehicle.plate}</Plate>
                <span className="mt-0.5 block text-xs text-muted-foreground">{trip.route.name}</span>
              </Cell>
              {showCompany && <Cell>{trip.operator.name}</Cell>}
              <Cell>{trip.driver.name}</Cell>
              <Cell>
                <RideLine metres={trip.distanceMetres} />
              </Cell>
              <Cell>
                <TripStatus status={trip.status} />
              </Cell>
              <Cell className="font-bold whitespace-nowrap">{sum(trip.farePaisa)}</Cell>
              <Cell className="whitespace-nowrap">{sum(trip.ownerPaisa)}</Cell>
              <Cell className="whitespace-nowrap">{sum(trip.driverPaisa)}</Cell>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
