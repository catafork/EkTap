import { Plus } from 'lucide-react';
import type { OwnerOperator, OwnerRoute, OwnerVehicle } from '../../../shared/api';
import { PAISA_PER_RUPEE } from '../../../shared/money';
import { api, listOf, post, useList, useLoad } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Cell,
  Field,
  ListBody,
  LoadFailed,
  Notice,
  PageHeader,
  Panel,
  Plate,
  Select,
  Table,
  Tag,
  TextInput,
  textOf,
} from '@/components/kit';
import { paisaFrom } from '@/format';
import { useLocale } from '@/i18n/lang';

async function loadChoices() {
  const [operators, routes] = await Promise.all([
    listOf<OwnerOperator>('/owner/operators'),
    listOf<OwnerRoute>('/owner/routes'),
  ]);
  return { operators, routes };
}

function RouteChoice({ routes, value }: { routes: OwnerRoute[]; value?: string }) {
  const { t } = useLocale();
  return (
    <Field label={t('Route', 'रुट')}>
      <Select name="routeId" required defaultValue={value}>
        {routes.map((route) => (
          <option key={route.id} value={route.id}>
            {route.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function Vehicles() {
  const { t, money } = useLocale();
  const { data: choices, failed, reload } = useLoad(loadChoices);
  const list = useList<OwnerVehicle>('/owner/vehicles');
  const { operators, routes } = choices ?? { operators: [], routes: [] };
  const perDay = (paisa: number) => t(`${money(paisa)} a day`, `दिनको ${money(paisa)}`);
  return (
    <>
      <PageHeader
        title={t('Buses', 'बसहरू')}
        actions={
          <ActionDialog
            trigger={
              <Button size="lg" disabled={operators.length === 0}>
                <Plus />
                {t('Add a bus', 'बस थप्नुहोस्')}
              </Button>
            }
            title={t('Add a bus or tempo', 'बस वा टेम्पो थप्नुहोस्')}
            submit={t('Add', 'थप्नुहोस्')}
            onSubmit={async (form) => {
              await post('/owner/vehicles', {
                operatorId: textOf(form, 'operatorId'),
                plate: textOf(form, 'plate'),
                kind: textOf(form, 'kind'),
                routeId: textOf(form, 'routeId'),
              });
              await list.reload();
            }}
          >
            {operators.length > 1 ? (
              <Field label={t('Company', 'कम्पनी')}>
                <Select name="operatorId">
                  {operators.map((operator) => (
                    <option key={operator.id} value={operator.id}>
                      {operator.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <input type="hidden" name="operatorId" value={operators[0]?.id ?? ''} />
            )}
            <Field label={t('Number plate', 'नम्बर प्लेट')}>
              <TextInput name="plate" required placeholder="Ko 1 Kha 4567" />
            </Field>
            <Field label={t('Kind', 'प्रकार')}>
              <Select name="kind">
                <option value="BUS">{t('Bus', 'बस')}</option>
                <option value="TEMPO">{t('Tempo', 'टेम्पो')}</option>
              </Select>
            </Field>
            <RouteChoice routes={routes} />
          </ActionDialog>
        }
      >
        {t(
          'Drivers pick one of these at the start of a shift.',
          'चालकले काम सुरु गर्दा यीमध्ये एउटा छान्छन्।',
        )}
      </PageHeader>
      {choices === null && failed && (
        <LoadFailed
          what={t(
            'Could not load your companies and routes, so a bus cannot be added yet.',
            'कम्पनी र रुट लोड भएनन्, त्यसैले अहिले बस थप्न मिल्दैन।',
          )}
          onRetry={() => void reload()}
        />
      )}
      {choices !== null && operators.length === 0 && (
        <Notice>
          {t(
            'You can add a bus once EkTap has set up your company.',
            'EkTap ले तपाईंको कम्पनी सेटअप गरेपछि बस थप्न सक्नुहुन्छ।',
          )}
        </Notice>
      )}
      <Panel>
        <ListBody list={list} empty={t('No buses yet. Add your first one with the button above.', 'अहिलेसम्म बस छैन। माथिको बटनबाट पहिलो बस थप्नुहोस्।')}>
          {(vehicles) => (
            <Table
              numeric={[2]}
              head={[t('Bus', 'बस'), t('Route', 'रुट'), t('Daily lease', 'दैनिक ठेक्का'), '']}
            >
              {vehicles.map((vehicle) => (
                <tr key={vehicle.id} className={vehicle.status === 'RETIRED' ? 'opacity-60' : ''}>
                  <Cell>
                    <Plate>{vehicle.plate}</Plate>
                    <span className="block text-xs text-muted-foreground">
                      {vehicle.kind === 'BUS' ? t('Bus', 'बस') : t('Tempo', 'टेम्पो')}
                    </span>
                  </Cell>
                  <Cell>{vehicle.routeName}</Cell>
                  <Cell className="whitespace-nowrap">
                    {vehicle.dailyLeasePaisa === null ? (
                      <span className="text-muted-foreground">{t('Not set', 'राखिएको छैन')}</span>
                    ) : (
                      perDay(vehicle.dailyLeasePaisa)
                    )}
                  </Cell>
                  <Cell className="text-right">
                    {vehicle.status === 'RETIRED' ? (
                      <Tag>{t('Retired', 'हटाइएको')}</Tag>
                    ) : (
                      <span className="flex justify-end gap-1">
                        <ActionDialog
                          trigger={<Button variant="ghost">{t('Edit', 'सच्याउनुहोस्')}</Button>}
                          title={t(`Edit ${vehicle.plate}`, `${vehicle.plate} सच्याउनुहोस्`)}
                          submit={t('Save', 'सेभ गर्नुहोस्')}
                          onSubmit={async (form) => {
                            await api(`/owner/vehicles/${vehicle.id}`, 'PATCH', {
                              plate: textOf(form, 'plate'),
                              routeId: textOf(form, 'routeId'),
                            });
                            const lease = textOf(form, 'lease');
                            await api(`/owner/vehicles/${vehicle.id}/lease`, 'PUT', {
                              dailyLeasePaisa: lease === '' ? null : paisaFrom(lease),
                            });
                            await list.reload();
                          }}
                        >
                          <Field label={t('Number plate', 'नम्बर प्लेट')}>
                            <TextInput name="plate" required defaultValue={vehicle.plate} />
                          </Field>
                          <RouteChoice routes={routes} value={vehicle.routeId} />
                          <Field
                            label={t('Daily lease (thekka) in rupees', 'दैनिक ठेक्का, रुपैयाँमा')}
                            hint={t(
                              'What you charge a driver a day without EkTap. Only used to compare the two, under Split and lease.',
                              'EkTap बिना चालकसँग दिनको लिने रकम। ‘बाँडफाँट र ठेक्का’ मा तुलना गर्न मात्र प्रयोग हुन्छ।',
                            )}
                          >
                            <TextInput
                              name="lease"
                              type="number"
                              min={1}
                              step={1}
                              defaultValue={
                                vehicle.dailyLeasePaisa === null
                                  ? ''
                                  : vehicle.dailyLeasePaisa / PAISA_PER_RUPEE
                              }
                            />
                          </Field>
                        </ActionDialog>
                        <ActionDialog
                          trigger={<Button variant="ghost">{t('Retire', 'हटाउनुहोस्')}</Button>}
                          title={t(`Retire ${vehicle.plate}?`, `${vehicle.plate} हटाउने?`)}
                          description={t(
                            'No phone can start a shift on it any more. Its trips and earnings stay.',
                            'अब कुनै फोनले यसमा काम सुरु गर्न सक्दैन। यसका यात्रा र आम्दानी रहिरहन्छन्।',
                          )}
                          submit={t('Retire it', 'हटाउनुहोस्')}
                          danger
                          onSubmit={async () => {
                            await post(`/owner/vehicles/${vehicle.id}/retire`);
                            await list.reload();
                          }}
                        />
                      </span>
                    )}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
