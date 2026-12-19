import { useState } from 'react';
import { Plus } from 'lucide-react';
import type {
  LeaseComparison,
  LeaseComparisonResponse,
  OwnerOperator,
  OwnerVehicle,
  SplitRuleVersion,
} from '../../../shared/api';
import { nepalDay, nepalDayStart } from '../../../shared/nepalTime';
import { listOf, post, useApi, useList, useLoad } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Cell,
  Empty,
  Field,
  ListBody,
  LoadFailed,
  PageHeader,
  Panel,
  Plate,
  Select,
  Table,
  TextInput,
  TextLink,
  textOf,
} from '@/components/kit';
import { paisaFrom } from '@/format';
import { useLocale } from '@/i18n/lang';

async function loadChoices() {
  const [operators, vehicles] = await Promise.all([
    listOf<OwnerOperator>('/owner/operators'),
    listOf<OwnerVehicle>('/owner/vehicles'),
  ]);
  return { operators, vehicles: vehicles.filter((vehicle) => vehicle.status === 'ACTIVE') };
}

type Choices = Awaited<ReturnType<typeof loadChoices>>;

/** A new split: for a whole company, or for one bus ("vehicle:<id>"). */
function NewSplit({ choices, reload }: { choices: Choices; reload: () => Promise<void> }) {
  const { t, number } = useLocale();
  const { operators, vehicles } = choices;
  const [target, setTarget] = useState('');
  const [percent, setPercent] = useState(70);
  const [useDefault, setUseDefault] = useState(false);
  const vehicle = vehicles.find((row) => row.id === target);
  const followsDefault = useDefault && vehicle !== undefined;

  return (
    <ActionDialog
      trigger={
        <Button size="lg" disabled={operators.length === 0}>
          <Plus />
          {t('New split', 'नयाँ बाँडफाँट')}
        </Button>
      }
      title={t('New split', 'नयाँ बाँडफाँट')}
      description={t(
        'It is for trips that begin from then on. Earlier trips keep the split they began with.',
        'यो त्यसपछि सुरु हुने यात्रामा लागू हुन्छ। पहिलेका यात्राको बाँडफाँट बदलिँदैन।',
      )}
      submit={t('Save', 'सेभ गर्नुहोस्')}
      onSubmit={async (form) => {
        const start = textOf(form, 'startsOn');
        await post('/owner/split-rules', {
          operatorId: vehicle?.operatorId ?? (target || operators[0].id),
          vehicleId: vehicle?.id ?? null,
          startsAt: start === '' ? undefined : nepalDayStart(start)?.toISOString(),
          ...(followsDefault
            ? { useOperatorDefault: true }
            : {
                ownerPercent: percent,
                driverPercent: 100 - percent,
                dailyFuelPaisa: paisaFrom(textOf(form, 'fuel') || '0'),
              }),
        });
        await reload();
      }}
    >
      <Field label={t('For', 'कसका लागि')}>
        <Select value={target} onChange={(event) => setTarget(event.target.value)}>
          {operators.map((operator, index) => (
            <option key={operator.id} value={index === 0 ? '' : operator.id}>
              {t(`All buses of ${operator.name}`, `${operator.name} का सबै बस`)}
            </option>
          ))}
          {vehicles.map((row) => (
            <option key={row.id} value={row.id}>
              {t(`Only ${row.plate}`, `${row.plate} मात्र`)}
            </option>
          ))}
        </Select>
      </Field>
      {vehicle !== undefined && (
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={useDefault}
            onChange={(event) => setUseDefault(event.target.checked)}
            className="size-5 accent-primary"
          />
          {t(
            'Go back to the company’s split for this bus',
            'यो बसमा फेरि कम्पनीकै बाँडफाँट लागू गर्नुहोस्',
          )}
        </label>
      )}
      {!followsDefault && (
        <>
          <Field
            label={t(
              `You ${percent}%, the driver ${100 - percent}%`,
              `तपाईं ${number(percent)}%, चालक ${number(100 - percent)}%`,
            )}
          >
            <input
              type="range"
              min={0}
              max={100}
              value={percent}
              onChange={(event) => setPercent(Number(event.target.value))}
              className="h-11 w-full accent-primary"
            />
          </Field>
          <Field
            label={t('Fuel each day, in rupees', 'दिनको इन्धन, रुपैयाँमा')}
            hint={t(
              'Taken for you from each bus’s first fares of the day, before the split. 0 for none.',
              'बाँड्नुअघि हरेक बसको दिनको सुरुको भाडाबाट तपाईंका लागि काटिन्छ। नचाहिए ० राख्नुहोस्।',
            )}
          >
            <TextInput name="fuel" type="number" min={0} step={1} defaultValue={0} />
          </Field>
        </>
      )}
      <Field
        label={t('Starts', 'सुरु हुने दिन')}
        hint={t('Leave empty to start now.', 'अहिले नै सुरु गर्न खाली छोड्नुहोस्।')}
      >
        <TextInput name="startsOn" type="date" min={nepalDay(new Date(Date.now() + 86_400_000))} />
      </Field>
    </ActionDialog>
  );
}

function Comparison({ period }: { period: LeaseComparison }) {
  const { t, money, number, count } = useLocale();
  const { totals } = period;
  const better = totals.ektap.ownerPaisa - totals.lease.ownerPaisa;
  return (
    <Panel
      title={t(`Last ${period.days} days`, `पछिल्ला ${number(period.days)} दिन`)}
      hint={
        period.vehicles.length === 0
          ? undefined
          : better >= 0
            ? t(
                `EkTap earned you ${money(better)} more than the lease would have.`,
                `EkTap बाट ठेक्काभन्दा ${money(better)} बढी आम्दानी भयो।`,
              )
            : t(
                `The lease would have earned you ${money(-better)} more than EkTap.`,
                `ठेक्काबाट EkTap भन्दा ${money(-better)} बढी आम्दानी हुन्थ्यो।`,
              )
      }
    >
      {period.vehicles.length === 0 ? (
        <Empty action={<TextLink to="/owner/buses">{t('Go to Buses', 'बसहरूमा जानुहोस्')}</TextLink>}>
          {t(
            'Set a daily lease on a bus to see the two side by side.',
            'दुवैलाई सँगै हेर्न बसमा दैनिक ठेक्का राख्नुहोस्।',
          )}
        </Empty>
      ) : (
        <Table
          numeric={[1, 2, 3, 4, 5]}
          head={[
            t('Bus', 'बस'),
            t('Days with fares', 'भाडा उठेका दिन'),
            t('You: lease', 'तपाईं: ठेक्का'),
            t('You: EkTap', 'तपाईं: EkTap'),
            t('Driver: lease', 'चालक: ठेक्का'),
            t('Driver: EkTap', 'चालक: EkTap'),
          ]}
        >
          {period.vehicles.map((vehicle) => (
            <tr key={vehicle.id}>
              <Cell className="whitespace-nowrap">
                <Plate>{vehicle.plate}</Plate>
                <span className="block text-xs text-muted-foreground">
                  {t(
                    `${money(vehicle.dailyLeasePaisa)} a day`,
                    `दिनको ${money(vehicle.dailyLeasePaisa)}`,
                  )}
                </span>
              </Cell>
              <Cell>{count(vehicle.daysWithData, 'day', 'दिन')}</Cell>
              <Cell>{money(vehicle.lease.ownerPaisa)}</Cell>
              <Cell className="font-bold">{money(vehicle.ektap.ownerPaisa)}</Cell>
              <Cell>{money(vehicle.lease.driverPaisa)}</Cell>
              <Cell className="font-bold">{money(vehicle.ektap.driverPaisa)}</Cell>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

export function Split() {
  const { t, money, number, dateTime } = useLocale();
  const { data: choices, failed, reload } = useLoad(loadChoices);
  const rules = useList<SplitRuleVersion>('/owner/split-rules');
  const comparison = useApi<LeaseComparisonResponse>('/owner/lease-comparison');
  const nameOf = new Map(choices?.operators.map((operator) => [operator.id, operator.name]));
  return (
    <>
      <PageHeader
        title={t('Split and lease', 'बाँडफाँट र ठेक्का')}
        actions={choices && <NewSplit choices={choices} reload={rules.reload} />}
      >
        {t(
          'How each fare is shared between you and the driver, and how that compares with a daily lease.',
          'हरेक भाडा तपाईं र चालकबीच कसरी बाँडिन्छ, र दैनिक ठेक्कासँग तुलना गर्दा कस्तो छ।',
        )}
      </PageHeader>
      {choices === null && failed && (
        <LoadFailed
          what={t(
            'Could not load your buses, so a new split cannot be made yet.',
            'बस लोड भएनन्, त्यसैले अहिले नयाँ बाँडफाँट बनाउन मिल्दैन।',
          )}
          onRetry={() => void reload()}
        />
      )}
      <Panel
        title={t('Splits', 'बाँडफाँटहरू')}
        hint={t(
          'The latest first. An old one is never changed.',
          'पछिल्लो सबैभन्दा माथि। पुरानो कहिल्यै बदलिँदैन।',
        )}
      >
        <ListBody list={rules} empty={t('None yet.', 'अहिलेसम्म छैन।')}>
          {(items) => (
            <Table
              numeric={[1, 2, 3]}
              head={[
                t('For', 'कसका लागि'),
                t('You', 'तपाईं'),
                t('Driver', 'चालक'),
                t('Fuel first', 'पहिले इन्धन'),
                t('From', 'देखि'),
              ]}
            >
              {items.map((rule) => (
                <tr key={rule.id}>
                  <Cell className="font-semibold">
                    {rule.vehicle ? (
                      <Plate>{rule.vehicle.plate}</Plate>
                    ) : (
                      t(
                        `All of ${nameOf.get(rule.operatorId) ?? 'your buses'}`,
                        `${nameOf.get(rule.operatorId) ?? 'तपाईं'} का सबै बस`,
                      )
                    )}
                  </Cell>
                  {rule.ownerPercent === null ? (
                    <Cell colSpan={3} className="text-muted-foreground">
                      {t('The company’s split again', 'फेरि कम्पनीकै बाँडफाँट')}
                    </Cell>
                  ) : (
                    <>
                      <Cell>{number(rule.ownerPercent)}%</Cell>
                      <Cell>{number(rule.driverPercent ?? 0)}%</Cell>
                      <Cell>
                        {rule.dailyFuelPaisa === 0
                          ? '—'
                          : t(
                              `${money(rule.dailyFuelPaisa)} a day`,
                              `दिनको ${money(rule.dailyFuelPaisa)}`,
                            )}
                      </Cell>
                    </>
                  )}
                  <Cell className="whitespace-nowrap">
                    {/* An operator's first split starts in 2000: before any trip there is. */}
                    {rule.startsAt < '2001' ? t('The start', 'सुरुदेखि') : dateTime(rule.startsAt)}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
      {comparison.data === null ? (
        comparison.failed ? (
          <LoadFailed
            what={t(
              'Could not load the comparison with a lease.',
              'ठेक्कासँगको तुलना लोड भएन।',
            )}
            onRetry={() => void comparison.reload()}
          />
        ) : (
          <div className="h-40 animate-pulse rounded-2xl bg-card" />
        )
      ) : (
        comparison.data.periods.map((period) => <Comparison key={period.days} period={period} />)
      )}
      <p className="text-sm text-muted-foreground">
        {t(
          'The comparison counts only days a bus took fares on. Under a lease the driver buys the fuel, and with EkTap you do.',
          'तुलनामा बसले भाडा उठाएका दिन मात्र गनिन्छन्। ठेक्कामा इन्धन चालकले किन्छन्, EkTap मा तपाईंले।',
        )}
      </p>
    </>
  );
}
