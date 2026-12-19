import { useState } from 'react';
import type { OwnerDriver, OwnerVehicle, TripRecord } from '../../../shared/api';
import { nepalDay } from '../../../shared/nepalTime';
import { listOf, useList, useLoad, withQuery } from '@/api';
import {
  Field,
  Filters,
  ListBody,
  LoadFailed,
  PageHeader,
  Panel,
  Select,
  TextInput,
} from '@/components/kit';
import { TripTable } from '@/components/trips';
import { useLocale } from '@/i18n/lang';

async function loadChoices() {
  const [vehicles, drivers] = await Promise.all([
    listOf<OwnerVehicle>('/owner/vehicles'),
    listOf<OwnerDriver>('/owner/drivers'),
  ]);
  return { vehicles, drivers };
}

export function Trips() {
  const { t } = useLocale();
  const today = nepalDay(new Date());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const { data: choices, failed, reload } = useLoad(loadChoices);
  const list = useList<TripRecord>(
    // Without a first day the server takes the last one only, so ask for everything before it.
    withQuery('/owner/trips', { from: from || (to && '2025-01-01'), to, vehicleId, driverId }),
  );
  const inUse = [from, to, vehicleId, driverId].filter((value) => value !== '').length;
  return (
    <>
      <PageHeader title={t('Trips', 'यात्राहरू')}>
        {t(
          'Each ride with what was paid and how it was shared. The latest first.',
          'हरेक यात्रामा कति तिरियो र कसरी बाँडियो। पछिल्लो सबैभन्दा माथि।',
        )}
      </PageHeader>
      <Panel>
        <Filters inUse={inUse} className="grid-cols-2 lg:grid-cols-4">
          <Field label={t('From', 'देखि')}>
            <TextInput type="date" max={to || today} value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label={t('To', 'सम्म')}>
            <TextInput type="date" min={from} max={today} value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label={t('Bus', 'बस')}>
            <Select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}>
              <option value="">{t('All', 'सबै')}</option>
              {choices?.vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.plate}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('Driver', 'चालक')}>
            <Select value={driverId} onChange={(event) => setDriverId(event.target.value)}>
              <option value="">{t('All', 'सबै')}</option>
              {choices?.drivers.map((driver) => (
                <option key={driver.id} value={driver.id}>
                  {driver.name}
                </option>
              ))}
            </Select>
          </Field>
        </Filters>
        {choices === null && failed && (
          <div className="mb-5">
            <LoadFailed
              what={t(
                'Could not load your buses and drivers to choose from.',
                'छान्नका लागि बस र चालक लोड भएनन्।',
              )}
              onRetry={() => void reload()}
            />
          </div>
        )}
        <ListBody
          list={list}
          empty={
            inUse > 0
              ? t('No trips match these filters.', 'यी फिल्टरमा मिल्ने यात्रा छैन।')
              : t(
                  'No trips yet. They show here once a driver takes the first fare.',
                  'अहिलेसम्म कुनै यात्रा छैन। चालकले पहिलो भाडा लिएपछि यहाँ देखिन्छ।',
                )
          }
        >
          {(trips) => <TripTable trips={trips} />}
        </ListBody>
      </Panel>
    </>
  );
}
