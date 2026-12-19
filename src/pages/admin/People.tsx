import { useState } from 'react';
import type { Person } from '../../../shared/api';
import { ROLES } from '../../../shared/roles';
import type { Role } from '../../../shared/roles';
import { useAccount } from '@/auth/useRole';
import { api, useList, withQuery } from '@/api';
import { Button } from '@/components/Button';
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
  textOf,
  TextInput,
} from '@/components/kit';
import { fullDate } from '@/format';

const ROLE_NAME: Record<Role, string> = { PASSENGER: 'Passenger', OWNER: 'Bus owner', ADMIN: 'Admin' };

export function People() {
  const [search, setSearch] = useState('');
  const list = useList<Person>(withQuery('/admin/profiles', { search }));
  const me = useAccount();
  return (
    <>
      <PageHeader title="People">
        Everyone who has signed in. A new account is a passenger until you change it.
      </PageHeader>
      <Panel
        actions={
          <TextInput
            type="search"
            aria-label="Find a person"
            placeholder="Part of an email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="w-64 max-w-full"
          />
        }
      >
        <ListBody list={list} empty="Nobody.">
          {(people) => (
            <Table head={['Email', 'Role', 'Since', '']}>
              {people.map((person) => (
                <tr key={person.id}>
                  <Cell className="font-semibold break-all">
                    {person.email ?? <span className="text-muted-foreground">Email unknown</span>}
                    {person.email !== null && person.email === me?.email && ' (you)'}
                  </Cell>
                  <Cell>
                    <Tag tone={person.role === 'ADMIN' ? 'warning' : person.role === 'OWNER' ? 'info' : 'neutral'}>
                      {ROLE_NAME[person.role]}
                    </Tag>
                  </Cell>
                  <Cell className="whitespace-nowrap">{fullDate(person.createdAt)}</Cell>
                  <Cell className="text-right">
                    <ActionDialog
                      trigger={<Button variant="ghost">Change role</Button>}
                      title={`Role of ${person.email ?? 'this person'}`}
                      description="It takes effect at once. An admin can see and change everything."
                      submit="Save"
                      onSubmit={async (form) => {
                        await api(`/admin/profiles/${person.id}`, 'PATCH', { role: textOf(form, 'role') });
                        await list.reload();
                      }}
                    >
                      <Field label="Role">
                        <Select name="role" defaultValue={person.role}>
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_NAME[role]}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </ActionDialog>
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
