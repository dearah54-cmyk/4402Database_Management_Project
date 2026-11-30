import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listSchema } from '../src/schema.ts';
import { emptyDb } from './helpers.ts';

test('the schema lists each table with its keys underlined, its foreign keys, unique columns and notes', async () => {
  const db = await emptyDb();
  // bill names its foreign-key columns in the other order than the table holds them, and stay
  // has a two-column primary key: the list must follow the constraint, not the table.
  await db.exec(`
    create table owner (id integer generated always as identity primary key, email text not null unique);
    comment on table owner is 'a person who
      brings a pet';
    comment on column owner.email is 'where we "write" to them';
    create table pet (
      id integer generated always as identity primary key,
      owner_id integer not null references owner,
      vet_id integer references owner,
      born timestamptz
    );
    create table microchip (pet_id integer primary key references pet, code text not null);
    create table class (id integer primary key, about text);
    comment on column class.about is '~5 to ~10 miles';
    create table visit (
      id integer primary key,
      pet_id integer not null,
      owner_id integer not null,
      unique (pet_id, owner_id)
    );
    create table bill (
      id integer primary key,
      owner_id integer not null,
      pet_id integer not null,
      foreign key (pet_id, owner_id) references visit (pet_id, owner_id)
    );
    create table stay (pet_id integer references pet, night date, primary key (pet_id, night));`);
  assert.equal(
    await listSchema(db),
    `# Relational schema

\`npm test\` writes this from \`db/migrations/\`, so never edit it by hand. A primary key is underlined. An arrow points from a foreign key to the table it refers to. A note on a column is its \`comment on column\`.

**owner**(<ins>id</ins>, email)

a person who brings a pet

- Unique: email
- \`email\`: where we "write" to them

**pet**(<ins>id</ins>, owner_id, vet_id, born)

- owner_id → owner(id)
- vet_id → owner(id)

**microchip**(<ins>pet_id</ins>, code)

- pet_id → pet(id)

**class**(<ins>id</ins>, about)

- \`about\`: \\~5 to \\~10 miles

**visit**(<ins>id</ins>, pet_id, owner_id)

- Unique: (pet_id, owner_id)

**bill**(<ins>id</ins>, owner_id, pet_id)

- (pet_id, owner_id) → visit(pet_id, owner_id)

**stay**(<ins>pet_id</ins>, <ins>night</ins>)

- pet_id → pet(id)
`,
  );
  await db.close();
});
