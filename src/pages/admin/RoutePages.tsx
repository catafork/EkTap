import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { AdminFareTable, AdminRoute, RouteDetail, RouteStopInput } from '../../../shared/api';
import { api, listOf, post, useAction, useApi, useList, useLoad } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Cell,
  Empty,
  Field,
  ListBody,
  LoadFailed,
  Loading,
  PageHeader,
  Panel,
  Select,
  Table,
  textOf,
  TextInput,
} from '@/components/kit';
import { regionName } from '@/format';

/** Regions with fares in force: a route cannot have any other. */
async function loadRegions(): Promise<string[]> {
  const tables = await listOf<AdminFareTable>('/admin/fare-tables');
  return [...new Set(tables.filter((table) => table.started).map((table) => table.region))];
}

function RouteFields({ route }: { route?: AdminRoute }) {
  const { data: regions } = useLoad(loadRegions);
  return (
    <>
      <Field label="Name">
        <TextInput
          name="name"
          required
          maxLength={100}
          defaultValue={route?.name}
          placeholder="Biratnagar to Itahari"
        />
      </Field>
      <Field label="Fares of">
        <Select name="fareRegion" key={regions?.join()} defaultValue={route?.fareRegion}>
          {regions?.map((region) => (
            <option key={region} value={region}>
              {regionName(region)}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

const readRoute = (form: FormData) => ({
  name: textOf(form, 'name'),
  fareRegion: textOf(form, 'fareRegion'),
});

export function RouteList() {
  const list = useList<AdminRoute>('/admin/routes');
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="Routes and stops"
        actions={
          <ActionDialog
            trigger={
              <Button size="lg">
                <Plus />
                New route
              </Button>
            }
            title="New route"
            description="Add its stops next."
            submit="Create"
            onSubmit={async (form) => {
              const route = await post<RouteDetail>('/admin/routes', readRoute(form));
              navigate(`/admin/routes/${route.id}`);
            }}
          >
            <RouteFields />
          </ActionDialog>
        }
      >
        Owners pick one of these for each bus. Phones show the stops, and the fare is by distance driven.
      </PageHeader>
      <Panel>
        <ListBody list={list} empty="No routes yet.">
          {(routes) => (
            <Table head={['Route', 'Fares of']}>
              {routes.map((route) => (
                <tr key={route.id}>
                  <Cell>
                    <Link
                      to={`/admin/routes/${route.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {route.name}
                    </Link>
                  </Cell>
                  <Cell>{regionName(route.fareRegion)}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}

/** A stop while it is being typed. `key` stays with it when it moves. */
type Draft = { key: number; name: string; nameNe: string; lat: string; lng: string; km: string };

let lastKey = 0;
const newKey = () => (lastKey += 1);

const draftsOf = (route: RouteDetail): Draft[] =>
  route.stops.map((stop) => ({
    key: newKey(),
    name: stop.name,
    nameNe: stop.nameNe ?? '',
    lat: String(stop.lat),
    lng: String(stop.lng),
    km: stop.manualKmFromStart === null ? '' : String(stop.manualKmFromStart),
  }));

function StopsEditor({ route, onSaved }: { route: RouteDetail; onSaved: () => Promise<void> }) {
  const [stops, setStops] = useState(() => draftsOf(route));
  const { busy, message, run } = useAction(onSaved);
  const change = (key: number, part: Partial<Draft>) =>
    setStops(stops.map((stop) => (stop.key === key ? { ...stop, ...part } : stop)));
  const move = (index: number, by: number) => {
    const next = [...stops];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setStops(next);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const input: RouteStopInput[] = stops.map((stop) => ({
          name: stop.name,
          nameNe: stop.nameNe.trim() || null,
          lat: Number(stop.lat),
          lng: Number(stop.lng),
          manualKmFromStart: stop.km === '' ? null : Number(stop.km),
        }));
        void run(() => api(`/admin/routes/${route.id}/stops`, 'PUT', { stops: input }), 'Saved.');
      }}
      className="space-y-4"
    >
      {stops.length === 0 ? (
        <Empty>No stops yet.</Empty>
      ) : (
        <Table head={['', 'Stop', 'In Nepali', 'Latitude', 'Longitude', 'Km from start', '']}>
          {stops.map((stop, index) => {
            const saved = route.stops[index];
            const what = `Stop ${index + 1}`;
            return (
              <tr key={stop.key}>
                <Cell className="text-muted-foreground tabular-nums">{index + 1}</Cell>
                <Cell>
                  <TextInput
                    required
                    aria-label={`${what}: name`}
                    value={stop.name}
                    onChange={(event) => change(stop.key, { name: event.target.value })}
                    className="min-w-36"
                  />
                </Cell>
                <Cell>
                  <TextInput
                    lang="ne"
                    aria-label={`${what}: name in Nepali`}
                    value={stop.nameNe}
                    onChange={(event) => change(stop.key, { nameNe: event.target.value })}
                    className="min-w-32"
                  />
                </Cell>
                {(['lat', 'lng'] as const).map((part) => (
                  <Cell key={part}>
                    <TextInput
                      type="number"
                      step="any"
                      required
                      aria-label={`${what}: ${part === 'lat' ? 'latitude' : 'longitude'}`}
                      value={stop[part]}
                      onChange={(event) => change(stop.key, { [part]: event.target.value })}
                      className="min-w-28"
                    />
                  </Cell>
                ))}
                <Cell>
                  <TextInput
                    type="number"
                    step="any"
                    min={0}
                    aria-label={`${what}: kilometres from the start`}
                    placeholder={saved?.name === stop.name ? String(saved.kmFromStart) : 'Worked out'}
                    value={stop.km}
                    onChange={(event) => change(stop.key, { km: event.target.value })}
                    className="min-w-24"
                  />
                </Cell>
                <Cell>
                  <span className="flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${stop.name || what} up`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${stop.name || what} down`}
                      disabled={index === stops.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${stop.name || what}`}
                      onClick={() => setStops(stops.filter((other) => other.key !== stop.key))}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </Cell>
              </tr>
            );
          })}
        </Table>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() =>
            setStops([...stops, { key: newKey(), name: '', nameNe: '', lat: '', lng: '', km: '' }])
          }
        >
          <Plus />
          Add a stop
        </Button>
        <Button type="submit" size="lg" disabled={busy}>
          Save the stops
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {message}
        </span>
      </div>
    </form>
  );
}

export function RouteDetailPage() {
  const { id = '' } = useParams();
  const path = `/admin/routes/${encodeURIComponent(id)}`;
  const { data: route, failed, reload } = useApi<RouteDetail>(path);
  if (route === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  return (
    <>
      <Link
        to="/admin/routes"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All routes
      </Link>
      <PageHeader
        title={route.name}
        actions={
          <ActionDialog
            trigger={
              <Button variant="outline" size="lg">
                Edit
              </Button>
            }
            title="Edit the route"
            submit="Save"
            onSubmit={async (form) => {
              await api(path, 'PATCH', readRoute(form));
              await reload();
            }}
          >
            <RouteFields route={route} />
          </ActionDialog>
        }
      >
        Charged at the fares of {regionName(route.fareRegion)}.
      </PageHeader>
      <Panel
        title="Stops, in order"
        hint="The distance between stops is worked out from their positions. Fill in the kilometres only where the road is longer than that."
      >
        <StopsEditor key={JSON.stringify(route.stops)} route={route} onSaved={reload} />
      </Panel>
    </>
  );
}
