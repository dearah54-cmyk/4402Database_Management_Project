import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawSchema } from '../src/schema.ts';
import { emptyDb } from './helpers.ts';

test('the diagram shows keys, notes, and how many rows each link allows', async () => {
  const db = await emptyDb();
  await db.exec(`
    create table owner (id integer generated always as identity primary key, email text not null unique);
    comment on column owner.email is 'where we "write"
      to them';
    create table pet (
      id integer generated always as identity primary key,
      owner_id integer not null references owner,
      vet_id integer references owner,
      born timestamptz
    );
    create table microchip (pet_id integer primary key references pet, code text not null);
    create table class (id integer primary key, about text);
    comment on column class.about is '~5 to ~10 miles';`);
  const tilde = String.fromCodePoint(0x223c);
  const diagram = (await drawSchema(db)).split('```mermaid\n')[1];
  assert.equal(
    diagram,
    `erDiagram
  "pet" ||--o| "microchip" : "pet_id"
  "owner" ||..o{ "pet" : "owner_id"
  "owner" |o..o{ "pet" : "vet_id"
  "class" {
    integer id PK
    text about "${tilde}5 to ${tilde}10 miles"
  }
  "microchip" {
    integer pet_id PK, FK
    text code
  }
  "owner" {
    integer id PK
    text email UK "where we 'write' to them"
  }
  "pet" {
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
