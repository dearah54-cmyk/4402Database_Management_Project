import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawSchema } from '../src/schema.ts';
import { emptyDb } from './helpers.ts';

test('the diagram shows keys, notes and which links may be empty', async () => {
  const db = await emptyDb();
  await db.exec(`
    create table owner (id integer generated always as identity primary key, email text not null unique);
    comment on column owner.email is 'where we "write"';
    create table pet (
      id integer generated always as identity primary key,
      owner_id integer not null references owner,
      vet_id integer references owner,
      born timestamptz
    );`);
  const diagram = (await drawSchema(db)).split('```mermaid\n')[1];
  assert.equal(
    diagram,
    `erDiagram
  owner ||--o{ pet : "owner_id"
  owner |o--o{ pet : "vet_id"
  owner {
    integer id PK
    text email UK "where we 'write'"
  }
  pet {
    integer id PK
    integer owner_id FK
    integer vet_id FK
    timestamptz born
  }
\`\`\`
`,
  );
  await db.close();
});
