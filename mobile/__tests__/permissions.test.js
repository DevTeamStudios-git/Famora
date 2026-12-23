import fs from 'fs';
import path from 'path';
import { PERMISSIONS } from '../src/permissions';

test('the names of permissions match the server', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../../src/lib/authorization/permissions.ts'),
    'utf8',
  );
  const list = source.slice(source.indexOf('PERMISSIONS = {'), source.indexOf('} as const'));
  const server = Object.fromEntries(
    [...list.matchAll(/"([a-z_]+\.[a-z_.]+)":\s*"([^"]+)"/g)].map(match => match.slice(1)),
  );
  expect(PERMISSIONS).toEqual(server);
});
