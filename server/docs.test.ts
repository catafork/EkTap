import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Each file with routes in it, and the path its routes are mounted under. */
const ROUTE_FILES = [
  ['server/app.ts', ''],
  ['server/reader.ts', '/api'],
  ['server/cardRoutes.ts', '/api/admin/cards'],
];

const ROUTE = /\b(?:app|router)\.(get|post|put|patch|delete)\('([^']+)'/g;

it('docs/API.md has a heading for every route, and no others', () => {
  const routes = ROUTE_FILES.flatMap(([file, mount]) =>
    [...readFileSync(file, 'utf8').matchAll(ROUTE)].map(
      ([, method, path]) => `${method.toUpperCase()} ${mount}${path}`.replace(/\/$/, ''),
    ),
  );
  const headings = [...readFileSync('docs/API.md', 'utf8').matchAll(/^### ([A-Z]+ \/\S+)/gm)];
  expect(headings.map(([, route]) => route).sort()).toEqual(routes.sort());
});
