import { Link } from 'react-router';
import type { TripRecord } from '../../shared/api';
import { Cell, Plate, Table, Tag } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { RideLine } from '@/components/RideLine';
import { dateTime, rupees } from '@/format';

const STATUS: Record<TripRecord['status'], [Tone, string]> = {
  OPEN: ['info', 'On board'],
  CLOSED: ['good', 'Completed'],
  AUTO_CLOSED: ['warning', 'No tap-off'],
  DISPUTED: ['bad', 'Under review'],
};

export function TripStatus({ status }: { status: TripRecord['status'] }) {
  const [tone, label] = STATUS[status];
  return <Tag tone={tone}>{label}</Tag>;
}

const money = (paisa: number | null) => (paisa === null ? '—' : rupees(paisa));

/** Trips with how each fare was shared. Give `link` where a trip has a page of its own. */
export function TripTable({ trips, link }: { trips: TripRecord[]; link?: (id: string) => string }) {
  return (
    <Table head={['Began', 'Bus', 'Driver', 'Ride', 'Status', 'Fare', 'Owner’s share', 'Driver’s share']}>
      {trips.map((trip) => (
        <tr key={trip.id}>
          <Cell className="whitespace-nowrap">
            {link ? (
              <Link to={link(trip.id)} className="font-medium text-primary hover:underline">
                {dateTime(trip.startedAt)}
              </Link>
            ) : (
              dateTime(trip.startedAt)
            )}
          </Cell>
          <Cell>
            <span className="md:block">
              <Plate>{trip.vehicle.plate}</Plate>
            </span>
            <span className="text-xs text-muted-foreground max-md:hidden">{trip.route.name}</span>
          </Cell>
          <Cell>{trip.driver.name}</Cell>
          <Cell>
            <RideLine metres={trip.distanceMetres} />
          </Cell>
          <Cell>
            <TripStatus status={trip.status} />
          </Cell>
          <Cell className="font-medium whitespace-nowrap tabular-nums">{money(trip.farePaisa)}</Cell>
          <Cell className="whitespace-nowrap tabular-nums">{money(trip.ownerPaisa)}</Cell>
          <Cell className="whitespace-nowrap tabular-nums">{money(trip.driverPaisa)}</Cell>
        </tr>
      ))}
    </Table>
  );
}
