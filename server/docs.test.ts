import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Each file with routes in it, and the path its routes are mounted under. */
const ROUTE_FILES = [
  ['server/app.ts', ''],
  ['server/dotm.ts', '/api/dotm'],
  ['server/reader.ts', '/api'],
  ['server/cardRoutes.ts', '/api/admin/cards'],
  ['server/admin.ts', '/api/admin'],
  ['server/trustRoutes.ts', '/api/admin'],
  ['server/owner.ts', '/api/owner'],
  ['server/wallet.ts', '/api/wallet'],
];

const ROUTE = /\b(?:app|router)\.(get|post|put|patch|delete)\(\s*'([^']+)'/g;

it('docs/API.md has a heading for every route, and no others', () => {
  const routes = ROUTE_FILES.flatMap(([file, mount]) =>
    [...readFileSync(file, 'utf8').matchAll(ROUTE)].map(
      ([, method, path]) => `${method.toUpperCase()} ${mount}${path}`.replace(/\/$/, ''),
    ),
  );
  const headings = [...readFileSync('docs/API.md', 'utf8').matchAll(/^### ([A-Z]+ \/\S+)/gm)];
  expect(headings.map(([, route]) => route).sort()).toEqual(routes.sort());
});

it('docs/API.md explains every error code', () => {
  const union = readFileSync('shared/api.ts', 'utf8').match(/export type ErrorCode =([^;]+);/)![1];
  const docs = readFileSync('docs/API.md', 'utf8');
  for (const [, code] of union.matchAll(/'([A-Z_]+)'/g)) expect(docs).toContain(`\`${code}\``);
});

it('the audit log is written by every route with which an admin or an owner changes something', () => {
  let found = 0;
  for (const file of ['admin', 'cardRoutes', 'owner', 'trustRoutes']) {
    const source = readFileSync(`server/${file}.ts`, 'utf8');
    const routes = [...source.matchAll(/router\.(?:post|put|patch|delete)\(\s*('[^']+'),\s*(\w+)/g)];
    expect(routes).toHaveLength([...source.matchAll(/router\.(?:post|put|patch|delete)\(/g)].length);
    for (const [, path, handler] of routes) {
      // changeStatus and close are audited(...) with a name filled in.
      expect(['audited', 'auditedJob', 'changeStatus', 'close'], `${file} ${path}`).toContain(handler);
    }
    found += routes.length;
  }
  expect(found).toBeGreaterThan(30);
  expect(readFileSync('server/app.ts', 'utf8')).not.toMatch(/app\.(post|put|patch|delete)\(/);
});
