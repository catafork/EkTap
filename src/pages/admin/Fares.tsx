import { useState } from 'react';
import type { ReactNode } from 'react';
import { ExternalLink, FileText, Plus, Trash2 } from 'lucide-react';
import type { AdminFareTable } from '../../../shared/api';
import { TIER_DISCOUNT_PERCENT } from '../../../shared/fares';
import { PAISA_PER_RUPEE } from '../../../shared/money';
import { addDays, nepalDay, nepalDayStart } from '../../../shared/nepalTime';
import { post, api, useList } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Field,
  ListBody,
  Notice,
  PageHeader,
  Panel,
  Tag,
  textOf,
  TextInput,
} from '@/components/kit';
import { FARE_PROPOSALS, type FareProposal, type ProposalLabel } from '@/data/fareProposals';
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

function labelTone(label: ProposalLabel): 'good' | 'info' | 'warning' {
  if (label === 'OFFICIAL') return 'good';
  if (label === 'CALCULATED') return 'info';
  return 'warning';
}

function diffText(currentPaisa: number | null, proposedPaisa: number): string {
  if (currentPaisa === null) return 'New';
  const delta = proposedPaisa - currentPaisa;
  if (delta === 0) return 'Unchanged';
  return `${delta > 0 ? '+' : ''}${rupees(delta)}`;
}

function findInForce(
  tables: readonly AdminFareTable[] | null,
  region: string,
): AdminFareTable | null {
  if (!tables) return null;
  return tables.find((table) => table.region === region && table.started) ?? null;
}

function ProposedFareCard({
  proposal,
  current,
  reload,
}: {
  proposal: FareProposal;
  current: AdminFareTable | null;
  reload: () => Promise<void>;
}) {
  const tomorrow = addDays(nepalDay(new Date()), 1);
  const canApprove = proposal.label === 'OFFICIAL' || proposal.label === 'CALCULATED';
  const currentSlabs = new Map(current?.slabs.map((slab) => [slab.upToKm, slab.farePaisa]) ?? []);

  return (
    <Panel
      title={regionName(proposal.region)}
      hint={`${proposal.title} · Notice ${proposal.noticeDate}`}
      actions={
        <>
          <Tag tone={labelTone(proposal.label)}>{proposal.label}</Tag>
          {canApprove && (
            <ActionDialog
              trigger={<Button variant="outline">Approve</Button>}
              title={`Approve ${regionName(proposal.region)}?`}
              description={`This submits ${proposal.slabs.length} slab(s) labelled ${proposal.label} to the fare tables API. Once the start date arrives, these fares cannot be edited.`}
              submit="Confirm approval"
              onSubmit={async (form) => {
                await post('/admin/fare-tables', {
                  region: proposal.region,
                  effectiveFrom: nepalDayStart(textOf(form, 'startsOn'))?.toISOString(),
                  slabs: proposal.slabs,
                  aboveTopSlabPaisa: proposal.aboveTopSlabPaisa,
                });
                await reload();
              }}
            >
              <Field label="Starts on" hint="Choose the date these fares take effect in Nepal time.">
                <TextInput
                  name="startsOn"
                  type="date"
                  required
                  min={current ? tomorrow : undefined}
                  defaultValue={tomorrow}
                />
              </Field>
              <div className="rounded-xl bg-muted p-3 text-sm">
                <p className="font-medium">
                  {current
                    ? `Replaces current ${regionName(proposal.region)} fares (from ${fullDate(current.effectiveFrom)}).`
                    : `Creates new region ${proposal.region} with no previous fares.`}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {proposal.slabs.length} slab(s), top fare {rupees(proposal.aboveTopSlabPaisa)}.
                </p>
              </div>
            </ActionDialog>
          )}
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-3">
          <a
            href={proposal.noticeUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
          >
            <ExternalLink className="size-3.5" />
            Official notice
          </a>
          {proposal.pdfUrl && (
            <a
              href={proposal.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
            >
              <FileText className="size-3.5" />
              Notice PDF
            </a>
          )}
        </div>

        <Notice tone={current ? 'info' : 'neutral'}>
          {current
            ? `Comparing against fares in force since ${fullDate(current.effectiveFrom)}.`
            : 'New region. No fares are in force yet.'}
        </Notice>

        {!canApprove && (
          <Notice tone="warning">
            Estimated fares cannot be approved for charging.
          </Notice>
        )}

        <div className="max-h-64 overflow-y-auto pr-1">
          <dl className="divide-y divide-border/60">
            {proposal.slabs.map((slab) => {
              const previous = currentSlabs.get(slab.upToKm) ?? null;
              return (
                <div key={slab.upToKm} className="flex items-center justify-between gap-4 py-2">
                  <dt>Up to {slab.upToKm} km</dt>
                  <dd className="flex items-center gap-3 tabular-nums">
                    {previous !== null && (
                      <span className="text-muted-foreground">{rupees(previous)}</span>
                    )}
                    <span className="font-semibold">{rupees(slab.farePaisa)}</span>
                    <span className="w-20 text-right text-xs text-muted-foreground">
                      {diffText(previous, slab.farePaisa)}
                    </span>
                  </dd>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-4 py-2">
              <dt>Longer</dt>
              <dd className="flex items-center gap-3 tabular-nums">
                {current && (
                  <span className="text-muted-foreground">{rupees(current.aboveTopSlabPaisa)}</span>
                )}
                <span className="font-semibold">{rupees(proposal.aboveTopSlabPaisa)}</span>
                <span className="w-20 text-right text-xs text-muted-foreground">
                  {diffText(current?.aboveTopSlabPaisa ?? null, proposal.aboveTopSlabPaisa)}
                </span>
              </dd>
            </div>
          </dl>
        </div>

        {proposal.notes.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {proposal.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

export function Fares({ proposals = FARE_PROPOSALS }: { proposals?: readonly FareProposal[] } = {}) {
  const list = useList<AdminFareTable>('/admin/fare-tables');
  return (
    <div className="space-y-8">
      <PageHeader
        title="Fares"
        actions={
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
      {proposals.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold">Proposed fares</h2>
            <p className="text-sm text-muted-foreground">
              Collected offline from official notices. Nothing charges until an admin approves it.
            </p>
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            {proposals.map((proposal) => (
              <ProposedFareCard
                key={proposal.id}
                proposal={proposal}
                current={findInForce(list.items, proposal.region)}
                reload={list.reload}
              />
            ))}
          </div>
        </section>
      )}
      <ListBody list={list} empty="No fares.">
        {(tables) => {
          const seen = new Set<string>();
          return (
            <div className="grid items-start gap-6 xl:grid-cols-2">
              {tables.map((table) => {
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
    </div>
  );
}
