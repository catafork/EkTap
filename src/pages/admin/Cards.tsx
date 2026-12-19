import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Plus } from 'lucide-react';
import type { AdminCard, CardReplacement, UnknownCard } from '../../../shared/api';
import { TIERS } from '../../../shared/cardRecord';
import { post, useList, withQuery } from '@/api';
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
  textOf,
  TextInput,
} from '@/components/kit';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cardNumber, dateTime, paisaFrom, rupees, tierName } from '@/format';

function Register({ uid, trigger }: { uid?: string; trigger: React.ReactNode }) {
  const navigate = useNavigate();
  return (
    <ActionDialog
      trigger={trigger}
      title="Register a card"
      description="The cash goes straight onto the card."
      submit="Register"
      onSubmit={async (form) => {
        const card = await post<AdminCard>('/admin/cards', {
          uid: textOf(form, 'uid'),
          tier: textOf(form, 'tier'),
          openingBalancePaisa: paisaFrom(textOf(form, 'cash')),
        });
        navigate(`/admin/cards/${card.uid}`);
      }}
    >
      <Field label="Card number" hint="Tap the card on the conductor app to see it.">
        <TextInput
          name="uid"
          required
          defaultValue={uid}
          autoComplete="off"
          placeholder="04A1 B2C3 D4E5 F6"
          className="font-mono uppercase placeholder:normal-case"
        />
      </Field>
      <Field label="Type">
        <Select name="tier">
          {TIERS.map((tier) => (
            <option key={tier} value={tier}>
              {tierName(tier)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Cash paid, in rupees">
        <TextInput name="cash" type="number" min={0} step={1} required defaultValue={0} />
      </Field>
    </ActionDialog>
  );
}

function AllCards() {
  const [search, setSearch] = useState('');
  const list = useList<AdminCard>(withQuery('/admin/cards', { search }));
  return (
    <Panel
      actions={
        <TextInput
          type="search"
          aria-label="Find a card"
          placeholder="Any part of a card number"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-72 font-mono uppercase placeholder:font-sans placeholder:normal-case"
        />
      }
    >
      <ListBody list={list} empty="No cards.">
        {(cards) => (
          <Table head={['Card', 'Type', 'Passenger', 'Status', 'Balance']}>
            {cards.map((card) => (
              <tr key={card.uid}>
                <Cell className="whitespace-nowrap">
                  <Link
                    to={`/admin/cards/${card.uid}`}
                    className="font-mono font-medium text-primary hover:underline"
                  >
                    {cardNumber(card.uid)}
                  </Link>
                </Cell>
                <Cell>{tierName(card.tier)}</Cell>
                <Cell className="text-muted-foreground">{card.linked ? 'Linked' : '—'}</Cell>
                <Cell>
                  <Tag tone={card.status === 'ACTIVE' ? 'good' : 'bad'}>
                    {card.status === 'ACTIVE' ? 'Active' : 'Blocked'}
                  </Tag>
                </Cell>
                <Cell
                  className={`font-medium tabular-nums ${card.balancePaisa < 0 ? 'text-destructive' : ''}`}
                >
                  {rupees(card.balancePaisa)}
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </ListBody>
    </Panel>
  );
}

function UnknownCards() {
  const list = useList<UnknownCard>('/admin/cards/unknown');
  return (
    <Panel title="Tapped but not registered" hint="Nobody was charged for these. The latest first.">
      <ListBody list={list} empty="None.">
        {(cards) => (
          <Table head={['Card', 'Seen', 'Last seen', '']}>
            {cards.map((card) => (
              <tr key={card.uid}>
                <Cell className="font-mono whitespace-nowrap">{cardNumber(card.uid)}</Cell>
                <Cell className="tabular-nums">{card.timesSeen}×</Cell>
                <Cell className="whitespace-nowrap">{dateTime(card.lastSeenAt)}</Cell>
                <Cell className="text-right">
                  <Register uid={card.uid} trigger={<Button variant="outline">Register</Button>} />
                </Cell>
              </tr>
            ))}
          </Table>
        )}
      </ListBody>
    </Panel>
  );
}

function LostCards() {
  const list = useList<CardReplacement>('/admin/replacements');
  return (
    <Panel
      title="Lost and replaced"
      hint="The balance waits 48 hours for trips that have not synced, and then moves with the daily job. To replace a card, open it."
    >
      <ListBody list={list} empty="None.">
        {(items) => (
          <Table head={['Lost card', 'New card', 'Replaced', 'Balance']}>
            {items.map((item) => (
              <tr key={item.id}>
                {[item.oldUid, item.newUid].map((uid) => (
                  <Cell key={uid} className="whitespace-nowrap">
                    <Link to={`/admin/cards/${uid}`} className="font-mono text-primary hover:underline">
                      {cardNumber(uid)}
                    </Link>
                  </Cell>
                ))}
                <Cell className="whitespace-nowrap">{dateTime(item.createdAt)}</Cell>
                <Cell>
                  {item.movedAt !== null ? (
                    <span className="tabular-nums">{rupees(item.movedPaisa)} moved</span>
                  ) : Date.parse(item.moveAfter) > Date.now() ? (
                    <span className="text-muted-foreground">Moves after {dateTime(item.moveAfter)}</span>
                  ) : (
                    <ActionDialog
                      trigger={<Button variant="outline">Move it now</Button>}
                      title="Move the balance now?"
                      description="The 48 hours are over. The daily job would do it tonight."
                      submit="Move it"
                      onSubmit={async () => {
                        await post(`/admin/replacements/${item.id}/move-balance`);
                        await list.reload();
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
  );
}

export function Cards() {
  return (
    <>
      <PageHeader
        title="Cards"
        actions={
          <Register
            trigger={
              <Button size="lg">
                <Plus />
                Register a card
              </Button>
            }
          />
        }
      >
        Open a card to top it up with cash, change its type, block it or replace it when it is lost.
      </PageHeader>
      <Tabs defaultValue="all" className="gap-4">
        <TabsList>
          <TabsTrigger value="all" className="px-3">
            All cards
          </TabsTrigger>
          <TabsTrigger value="unknown" className="px-3">
            Not registered
          </TabsTrigger>
          <TabsTrigger value="lost" className="px-3">
            Lost
          </TabsTrigger>
        </TabsList>
        <TabsContent value="all">
          <AllCards />
        </TabsContent>
        <TabsContent value="unknown">
          <UnknownCards />
        </TabsContent>
        <TabsContent value="lost">
          <LostCards />
        </TabsContent>
      </Tabs>
    </>
  );
}
