import { Plus } from 'lucide-react';
import type { OwnerOperator, OwnerRoute, OwnerVehicle } from '../../../shared/api';
import { PAISA_PER_RUPEE } from '../../../shared/money';
import { api, listOf, post, useList, useLoad } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Cell,
  Field,
  ListBody,
  PageHeader,
  Panel,
  Select,
  Table,
  Tag,
  TextInput,
  textOf,
} from '@/components/kit';
import { paisaFrom, rupees } from '@/format';

async function loadChoices() {
  const [operators, routes] = await Promise.all([
    listOf<OwnerOperator>('/owner/operators'),
    listOf<OwnerRoute>('/owner/routes'),
  ]);
  return { operators, routes };
}

function RouteChoice({ routes, value }: { routes: OwnerRoute[]; value?: string }) {
  return (
    <Field label="Route">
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
  const { data: choices } = useLoad(loadChoices);
  const list = useList<OwnerVehicle>('/owner/vehicles');
  const { operators, routes } = choices ?? { operators: [], routes: [] };
  return (
    <>
      <PageHeader
        title="Buses"
        actions={
          <ActionDialog
            trigger={
              <Button size="lg" disabled={operators.length === 0}>
                <Plus />
                Add a bus
              </Button>
            }
            title="Add a bus or tempo"
            submit="Add"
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
              <Field label="Company">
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
            <Field label="Number plate">
              <TextInput name="plate" required placeholder="Ko 1 Kha 4567" />
            </Field>
            <Field label="Kind">
              <Select name="kind">
                <option value="BUS">Bus</option>
                <option value="TEMPO">Tempo</option>
              </Select>
            </Field>
            <RouteChoice routes={routes} />
          </ActionDialog>
        }
      >
        Drivers pick one of these at the start of a shift.
      </PageHeader>
      <Panel>
        <ListBody list={list} empty="No buses yet. Add your first one.">
          {(vehicles) => (
            <Table head={['Bus', 'Route', 'Daily lease', '']}>
              {vehicles.map((vehicle) => (
                <tr key={vehicle.id} className={vehicle.status === 'RETIRED' ? 'opacity-60' : ''}>
                  <Cell>
                    <span className="block font-medium whitespace-nowrap">{vehicle.plate}</span>
                    <span className="block text-xs text-muted-foreground">
                      {vehicle.kind === 'BUS' ? 'Bus' : 'Tempo'}
                    </span>
                  </Cell>
                  <Cell>{vehicle.routeName}</Cell>
                  <Cell className="whitespace-nowrap tabular-nums">
                    {vehicle.dailyLeasePaisa === null ? (
                      <span className="text-muted-foreground">Not set</span>
                    ) : (
                      `${rupees(vehicle.dailyLeasePaisa)} a day`
                    )}
                  </Cell>
                  <Cell className="text-right">
                    {vehicle.status === 'RETIRED' ? (
                      <Tag>Retired</Tag>
                    ) : (
                      <span className="flex justify-end gap-1">
                        <ActionDialog
                          trigger={<Button variant="ghost">Edit</Button>}
                          title={`Edit ${vehicle.plate}`}
                          submit="Save"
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
                          <Field label="Number plate">
                            <TextInput name="plate" required defaultValue={vehicle.plate} />
                          </Field>
                          <RouteChoice routes={routes} value={vehicle.routeId} />
                          <Field
                            label="Daily lease (thekka) in rupees"
                            hint="What you charge a driver a day without EkTap. Only used to compare the two, under Split and lease."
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
                          trigger={<Button variant="ghost">Retire</Button>}
                          title={`Retire ${vehicle.plate}?`}
                          description="No phone can start a shift on it any more. Its trips and earnings stay."
                          submit="Retire it"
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
