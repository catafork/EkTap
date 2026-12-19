import { useState } from 'react';
import { Check, Copy, Plus } from 'lucide-react';
import type { OwnerDriver, OwnerOperator, OwnerPhone } from '../../../shared/api';
import { listOf, post, useList, useLoad } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Cell,
  Field,
  ListBody,
  PageHeader,
  Panel,
  Plate,
  Select,
  Table,
  Tag,
  TextInput,
  textOf,
} from '@/components/kit';
import { dateTime } from '@/format';

const loadOperators = () => listOf<OwnerOperator>('/owner/operators');

function Code({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        void navigator.clipboard.writeText(code).then(() => setCopied(true));
      }}
      className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-1.5 font-mono text-base font-medium tracking-widest text-accent-foreground"
    >
      {code}
      {copied ? <Check className="size-4" /> : <Copy className="size-4 opacity-60" />}
    </button>
  );
}

export function Drivers() {
  const { data: operators } = useLoad(loadOperators);
  const drivers = useList<OwnerDriver>('/owner/drivers');
  const phones = useList<OwnerPhone>('/owner/phones');
  return (
    <>
      <PageHeader
        title="Drivers and phones"
        actions={
          <ActionDialog
            trigger={
              <Button size="lg" disabled={!operators?.length}>
                <Plus />
                Add a driver
              </Button>
            }
            title="Add a driver"
            description="They get a code of their own, to sign in on the EkTap Conductor app."
            submit="Add"
            onSubmit={async (form) => {
              await post('/owner/drivers', {
                operatorId: textOf(form, 'operatorId'),
                name: textOf(form, 'name'),
              });
              await drivers.reload();
            }}
          >
            {(operators?.length ?? 0) > 1 ? (
              <Field label="Company">
                <Select name="operatorId">
                  {operators?.map((operator) => (
                    <option key={operator.id} value={operator.id}>
                      {operator.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <input type="hidden" name="operatorId" value={operators?.[0]?.id ?? ''} />
            )}
            <Field label="Name">
              <TextInput name="name" required autoComplete="off" />
            </Field>
          </ActionDialog>
        }
      >
        A driver types their code into the app at the start of each shift, and is paid for the trips
        taken with it.
      </PageHeader>

      <Panel title="Drivers">
        <ListBody list={drivers} empty="No drivers yet. Add your first one.">
          {(items) => (
            <Table head={['Name', 'Sign-in code', '']}>
              {items.map((driver) => (
                <tr key={driver.id} className={driver.status === 'DISABLED' ? 'opacity-60' : ''}>
                  <Cell className="font-medium">{driver.name}</Cell>
                  <Cell>
                    {driver.status === 'ACTIVE' ? (
                      <Code key={driver.code} code={driver.code} />
                    ) : (
                      <Tag>Disabled</Tag>
                    )}
                  </Cell>
                  <Cell>
                    {driver.status === 'ACTIVE' && (
                      <span className="flex justify-end gap-1">
                        <ActionDialog
                          trigger={<Button variant="ghost">New code</Button>}
                          title={`New code for ${driver.name}?`}
                          description="The old one stops working. Phones that are signed in already stay signed in."
                          submit="Make a new code"
                          onSubmit={async () => {
                            await post(`/owner/drivers/${driver.id}/new-code`);
                            await drivers.reload();
                          }}
                        />
                        <ActionDialog
                          trigger={<Button variant="ghost">Disable</Button>}
                          title={`Disable ${driver.name}?`}
                          description="Their code stops working for good. Sign their phone out below as well, if they still have it."
                          submit="Disable"
                          danger
                          onSubmit={async () => {
                            await post(`/owner/drivers/${driver.id}/disable`);
                            await drivers.reload();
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

      <Panel title="Phones" hint="Each sign-in on the app, the latest first.">
        <ListBody list={phones} empty="No phone has signed in yet.">
          {(items) => (
            <Table head={['Driver', 'Bus', 'Signed in', 'Last in touch', '']}>
              {items.map((phone) => (
                <tr key={phone.id}>
                  <Cell className="font-medium">{phone.driver.name}</Cell>
                  <Cell>
                    <Plate>{phone.vehicle.plate}</Plate>
                  </Cell>
                  <Cell className="whitespace-nowrap">{dateTime(phone.pairedAt)}</Cell>
                  <Cell className="whitespace-nowrap">
                    {phone.lastSyncAt === null ? 'Never' : dateTime(phone.lastSyncAt)}
                  </Cell>
                  <Cell className="text-right">
                    {phone.status === 'REVOKED' ? (
                      <Tag>Signed out</Tag>
                    ) : (
                      <ActionDialog
                        trigger={<Button variant="ghost">Sign out</Button>}
                        title={`Sign out ${phone.driver.name}’s phone?`}
                        description="It stops taking fares. Trips it has not sent yet still arrive for 24 hours."
                        submit="Sign it out"
                        danger
                        onSubmit={async () => {
                          await post(`/owner/phones/${phone.id}/revoke`);
                          await phones.reload();
                        }}
                      />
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
