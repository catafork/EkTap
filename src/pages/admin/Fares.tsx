import { useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AdminFareTable } from '../../../shared/api';
import { TIER_DISCOUNT_PERCENT } from '../../../shared/fares';
import { PAISA_PER_RUPEE } from '../../../shared/money';
import { addDays, nepalDay, nepalDayStart } from '../../../shared/nepalTime';
import { api, post, useList } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Field,
  ListBody,
  PageHeader,
  Panel,
  Tag,
  textOf,
  TextInput,
} from '@/components/kit';
import { fullDate, paisaFrom, regionName, rupees } from '@/format';

type Row = { upToKm: string; rupees: string };

const rowsOf = (table: AdminFareTable): Row[] =>
  table.slabs.map((slab) => ({
    upToKm: String(slab.upToKm),
    rupees: String(slab.farePaisa / PAISA_PER_RUPEE),
  }));

/** New fares, or other numbers for fares that have not started. */
function FareDialog({
  trigger,
  from,
  editing = false,
  reload,
}: {
  trigger: ReactNode;
  /** The fares to begin with. */
  from?: AdminFareTable;
  editing?: boolean;
  reload: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    from ? rowsOf(from) : [{ upToKm: '5', rupees: '' }],
  );
  const change = (index: number, part: Partial<Row>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...part } : row)));
  const tomorrow = addDays(nepalDay(new Date()), 1);

  return (
    <ActionDialog
      trigger={trigger}
      title={editing ? 'Change these fares' : 'New fares'}
      description={
        editing
          ? 'They have not started, so they can still change.'
          : 'They replace the region’s fares from the day you choose. Once they start they can never be changed, so that every trip keeps the fares it was made under.'
      }
      submit="Save"
      onSubmit={async (form) => {
        const fares = {
          slabs: rows.map((row) => ({ upToKm: Number(row.upToKm), farePaisa: paisaFrom(row.rupees) })),
          aboveTopSlabPaisa: paisaFrom(textOf(form, 'above')),
        };
        if (editing && from) {
          await api(`/admin/fare-tables/${from.id}`, 'PUT', fares);
        } else {
          await post('/admin/fare-tables', {
            ...fares,
            region: textOf(form, 'region').toUpperCase().replace(/\s+/g, '_'),
            effectiveFrom: nepalDayStart(textOf(form, 'startsOn'))?.toISOString(),
          });
        }
        await reload();
      }}
    >
      {!editing && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Region" hint="Routes choose one of these.">
            <TextInput name="region" required defaultValue={from?.region} placeholder="KOSHI" className="uppercase" />
          </Field>
          <Field label="Starts on">
            <TextInput name="startsOn" type="date" required min={tomorrow} defaultValue={tomorrow} />
          </Field>
        </div>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium">Full fares by distance</legend>
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-2 text-sm">
            <span className="w-10 shrink-0 text-muted-foreground">Up to</span>
            <TextInput
              type="number"
              step="any"
              min={0.1}
              required
              aria-label={`Slab ${index + 1}: kilometres`}
              value={row.upToKm}
              onChange={(event) => change(index, { upToKm: event.target.value })}
            />
            <span className="shrink-0 text-muted-foreground">km: Rs</span>
            <TextInput
              type="number"
              step={1}
              min={1}
              required
              aria-label={`Slab ${index + 1}: rupees`}
              value={row.rupees}
              onChange={(event) => change(index, { rupees: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove slab ${index + 1}`}
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((_, i) => i !== index))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          onClick={() => setRows([...rows, { upToKm: '', rupees: '' }])}
        >
          <Plus />
          Add a distance
        </Button>
      </fieldset>
      <Field label="Any longer distance, in rupees">
        <TextInput
          name="above"
          type="number"
          step={1}
          min={1}
          required
          defaultValue={from ? from.aboveTopSlabPaisa / PAISA_PER_RUPEE : ''}
        />
      </Field>
    </ActionDialog>
  );
}

export function Fares() {
  const list = useList<AdminFareTable>('/admin/fare-tables');
  return (
    <>
      <PageHeader
        title="Fares"
        actions={
          // Made again when the list changes, so that it begins with the latest fares.
          <FareDialog
            key={list.items?.[0]?.id}
            from={list.items?.[0]}
            reload={list.reload}
            trigger={
              <Button size="lg">
                <Plus />
                New fares
              </Button>
            }
          />
        }
      >
        Students pay {100 - TIER_DISCOUNT_PERCENT.STUDENT}% and seniors{' '}
        {100 - TIER_DISCOUNT_PERCENT.SENIOR}% of these, rounded to a whole rupee.
      </PageHeader>
      <ListBody list={list} empty="No fares.">
        {(tables) => {
          const seen = new Set<string>();
          return (
            <div className="grid items-start gap-6 xl:grid-cols-2">
              {tables.map((table) => {
                // The latest to have started in its region is the one in force.
                const isCurrent = table.started && !seen.has(table.region);
                if (table.started) seen.add(table.region);
                return (
                  <Panel
                    key={table.id}
                    title={regionName(table.region)}
                    hint={`From ${fullDate(table.effectiveFrom)}`}
                    actions={
                      table.started ? (
                        <Tag tone={isCurrent ? 'good' : 'neutral'}>{isCurrent ? 'In force' : 'Ended'}</Tag>
                      ) : (
                        <>
                          <Tag tone="info">Not started</Tag>
                          <FareDialog
                            key={JSON.stringify(table)}
                            editing
                            from={table}
                            reload={list.reload}
                            trigger={<Button variant="outline">Change</Button>}
                          />
                        </>
                      )
                    }
                    className={table.started && !isCurrent ? 'opacity-70' : ''}
                  >
                    <dl className="divide-y divide-border/60 text-sm">
                      {table.slabs.map((slab) => (
                        <div key={slab.upToKm} className="flex justify-between py-2">
                          <dt>Up to {slab.upToKm} km</dt>
                          <dd className="font-semibold tabular-nums">{rupees(slab.farePaisa)}</dd>
                        </div>
                      ))}
                      <div className="flex justify-between py-2">
                        <dt>Longer</dt>
                        <dd className="font-semibold tabular-nums">{rupees(table.aboveTopSlabPaisa)}</dd>
                      </div>
                    </dl>
                  </Panel>
                );
              })}
            </div>
          );
        }}
      </ListBody>
    </>
  );
}
