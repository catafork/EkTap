import { Plus } from 'lucide-react';
import type { AdminOperator, Person } from '../../../shared/api';
import { api, listOf, post, ShownError, useList } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Cell,
  Field,
  ListBody,
  PageHeader,
  Panel,
  Table,
  Tag,
  textOf,
  TextInput,
} from '@/components/kit';

/** The id of the person with this email, made an owner when they are still a passenger. */
async function ownerByEmail(email: string): Promise<string> {
  const found = await listOf<Person>(`/admin/profiles?search=${encodeURIComponent(email)}`);
  const person = found.find((row) => row.email?.toLowerCase() === email.toLowerCase());
  if (person === undefined) {
    throw new ShownError('No account has that email. The owner signs up on this website first.');
  }
  if (person.role === 'ADMIN') throw new ShownError('That account is an admin.');
  if (person.role === 'PASSENGER') {
    await api(`/admin/profiles/${person.id}`, 'PATCH', { role: 'OWNER' });
  }
  return person.id;
}

function OwnerEmail({ value }: { value?: string | null }) {
  return (
    <Field
      label="Owner’s email"
      hint="They sign up on this website first. Their account becomes an owner account."
    >
      <TextInput name="email" type="email" required defaultValue={value ?? ''} />
    </Field>
  );
}

function OwnerPercent({ value }: { value: number }) {
  return (
    <Field label="Owner’s share of each fare, %" hint="The driver gets the rest.">
      <TextInput name="percent" type="number" min={0} max={100} step={1} required defaultValue={value} />
    </Field>
  );
}

export function Companies() {
  const list = useList<AdminOperator>('/admin/operators');
  return (
    <>
      <PageHeader
        title="Bus companies"
        actions={
          <ActionDialog
            trigger={
              <Button size="lg">
                <Plus />
                Add a company
              </Button>
            }
            title="Add a bus company"
            description="The owner then adds their own buses and drivers."
            submit="Add and approve"
            onSubmit={async (form) => {
              const profileId = await ownerByEmail(textOf(form, 'email'));
              const { id } = await post<AdminOperator>('/admin/operators', {
                name: textOf(form, 'name'),
                ownerPercent: Number(textOf(form, 'percent')),
              });
              await api(`/admin/operators/${id}/owner`, 'PUT', { profileId });
              await post(`/admin/operators/${id}/approve`);
              await list.reload();
            }}
          >
            <Field label="Company name">
              <TextInput name="name" required maxLength={100} />
            </Field>
            <OwnerEmail />
            <OwnerPercent value={70} />
          </ActionDialog>
        }
      >
        Drivers of a company can start a shift once you have approved it.
      </PageHeader>
      <Panel>
        <ListBody list={list} empty="None yet.">
          {(operators) => (
            <Table head={['Company', 'Owner', 'Owner’s share', 'Status', '']}>
              {operators.map((operator) => {
                const path = `/admin/operators/${operator.id}`;
                return (
                  <tr key={operator.id}>
                    <Cell className="font-medium">{operator.name}</Cell>
                    <Cell className="text-muted-foreground">
                      {operator.ownerEmail ?? (operator.ownerId === null ? 'No owner yet' : 'Email unknown')}
                    </Cell>
                    <Cell className="tabular-nums">{operator.ownerPercent}%</Cell>
                    <Cell>
                      <Tag tone={operator.status === 'APPROVED' ? 'good' : 'warning'}>
                        {operator.status === 'APPROVED' ? 'Approved' : 'Waiting'}
                      </Tag>
                    </Cell>
                    <Cell>
                      <span className="flex justify-end gap-1">
                        {operator.status === 'PENDING' && (
                          <ActionDialog
                            trigger={<Button variant="outline">Approve</Button>}
                            title={`Approve ${operator.name}?`}
                            description="Its drivers can then start a shift and take fares."
                            submit="Approve"
                            onSubmit={async () => {
                              await post(`${path}/approve`);
                              await list.reload();
                            }}
                          />
                        )}
                        <ActionDialog
                          trigger={<Button variant="ghost">Edit</Button>}
                          title={`Edit ${operator.name}`}
                          description="A new share is for trips that begin from now on."
                          submit="Save"
                          onSubmit={async (form) => {
                            const name = textOf(form, 'name');
                            const ownerPercent = Number(textOf(form, 'percent'));
                            await api(path, 'PATCH', {
                              name,
                              // Sent only when it changed: each one starts a new split.
                              ownerPercent:
                                ownerPercent === operator.ownerPercent ? undefined : ownerPercent,
                            });
                            await list.reload();
                          }}
                        >
                          <Field label="Company name">
                            <TextInput name="name" required maxLength={100} defaultValue={operator.name} />
                          </Field>
                          <OwnerPercent value={operator.ownerPercent} />
                        </ActionDialog>
                        <ActionDialog
                          trigger={<Button variant="ghost">Owner</Button>}
                          title={`Owner of ${operator.name}`}
                          description="The new owner sees everything this company has. The old one no longer does."
                          submit="Save"
                          onSubmit={async (form) => {
                            const profileId = await ownerByEmail(textOf(form, 'email'));
                            await api(`${path}/owner`, 'PUT', { profileId });
                            await list.reload();
                          }}
                        >
                          <OwnerEmail value={operator.ownerEmail} />
                        </ActionDialog>
                      </span>
                    </Cell>
                  </tr>
                );
              })}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
