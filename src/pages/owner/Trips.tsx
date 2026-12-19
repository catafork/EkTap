import { useState } from 'react';
import type { OwnerDriver, OwnerVehicle, TripRecord } from '../../../shared/api';
import { nepalDay } from '../../../shared/nepalTime';
import { listOf, useList, useLoad, withQuery } from '@/api';
import { Field, ListBody, PageHeader, Panel, Select, TextInput } from '@/components/kit';
import { TripTable } from '@/components/trips';

async function loadChoices() {
  const [vehicles, drivers] = await Promise.all([
    listOf<OwnerVehicle>('/owner/vehicles'),
    listOf<OwnerDriver>('/owner/drivers'),
  ]);
  return { vehicles, drivers };
}

export function Trips() {
  const today = nepalDay(new Date());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const { data: choices } = useLoad(loadChoices);
  const list = useList<TripRecord>(
    // Without a first day the server takes the last one only, so ask for everything before it.
    withQuery('/owner/trips', { from: from || (to && '2025-01-01'), to, vehicleId, driverId }),
  );
  return (
    <>
      <PageHeader title="Trips">
        Each ride with what was paid and how it was shared. The latest first.
      </PageHeader>
      <Panel>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From">
            <TextInput type="date" max={to || today} value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="To">
            <TextInput type="date" min={from} max={today} value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Bus">
            <Select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>
              <option value="">All</option>
              {choices?.vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.plate}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Driver">
            <Select value={driverId} onChange={(event) => setDriverId(event.target.value)}>
              <option value="">All</option>
              {choices?.drivers.map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <ListBody list={list} empty="No trips.">
          {(trips) => <TripTable trips={trips} />}
        </ListBody>
      </Panel>
    </>
  );
}
