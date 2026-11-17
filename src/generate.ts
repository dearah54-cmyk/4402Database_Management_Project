// Made-up rows for every table the parish data does not fill: more people, suggestions, claims,
// opening hours, services, lead lists, notes, API keys and API calls.
//
// The same seed always writes the same rows, so everyone sees the same site and the test queries
// give the same answers. That is why nothing here reads the clock or Math.random(): the dates
// count from 1 November 2026, and every choice comes from a small random number generator that
// starts from the seed.
//
// npm run reset loads this after the sample rows (see loadSamples in src/migrate.ts).
// It writes with the plain connection, which is the database owner, so row-level security does
// not get in the way. Every private row still carries its own account_id.

import type { Role } from './account.tsx';
import type { Db, Queryable } from './db.ts';

const FIRST_NAMES = [
  'Amelie',
  'Beau',
  'Camille',
  'Dax',
  'Elodie',
  'Felix',
  'Gaby',
  'Henri',
  'Ines',
  'Jules',
  'Kayla',
  'Luc',
  'Marcelle',
  'Noah',
  'Odette',
  'Pierre',
  'Quincy',
  'Rene',
  'Simone',
  'Theo',
];
const LAST_NAMES = [
  'Arceneaux',
  'Broussard',
  'Comeaux',
  'Delahoussaye',
  'Guidry',
  'Hebert',
  'LeBlanc',
  'Mouton',
  'Naquin',
  'Prejean',
  'Robichaux',
  'Savoie',
  'Trahan',
  'Vidrine',
  'Zeringue',
];
const ROLES: Role[] = ['curator', 'contributor', 'owner', 'seller', 'developer'];
// Who the five sample people are (db/sample/001_accounts.sql). When they exist, each leads its
// role's group, so it gets data too.
const SAMPLE_PEOPLE: Record<Role, { name: string; email: string }> = {
  curator: { name: 'Cora Lee', email: 'cora@example.com' },
  contributor: { name: 'Cam Boudreaux', email: 'cam@example.com' },
  owner: { name: 'Olive Landry', email: 'olive@example.com' },
  seller: { name: 'Sam Thibodeaux', email: 'sam@example.com' },
  developer: { name: 'Devin Fontenot', email: 'devin@example.com' },
};
const STAGES = ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'];
const LIST_NAMES = ['Restaurants to call', 'New this month', 'Downtown', 'Follow up in spring'];
const SERVICES = [
  ['Delivery', 'We bring it to your door within the parish.'],
  ['Catering', 'Trays and platters for events of any size.'],
  ['Repairs', 'Same-week repairs, parts included.'],
  ['Consulting', 'A first visit to look at what you need.'],
  ['Gift cards', ''],
  ['Pickup', 'Order ahead and collect it at the counter.'],
  ['Online booking', ''],
  ['Free estimates', 'We quote before we start.'],
];
const EVIDENCE = [
  'I am the owner. My name is on the parish occupational licence.',
  'My phone number is the one listed for this business.',
  'I pay the parish licence fee every year as the owner.',
  'The business is registered in my name with the Secretary of State.',
];
const NOTES = [
  'Left a voicemail. Try again Thursday.',
  'Owner is interested but wants a quote first.',
  'Spoke with the manager. Sending an email.',
  'Closed on Mondays, so call mid-week.',
  'Asked us to come back after the holidays.',
  'Already has a supplier, but the contract ends in March.',
];
const FIXES: [string, string[]][] = [
  ['phone', ['225-555-0101', '225-555-0143', '225-555-0178', '225-555-0192']],
  ['website', ['https://example.com/shop', 'https://example.org', 'https://example.net/home']],
  ['street', ['100 Main St', '2250 Government St', '7400 Perkins Rd']],
];
// Only what the API can log: a call with no working key gets a 401 before it is logged, and the
// API has no other paths and no rate limit. A path goes with the status it really gets: page 0
// is a 400, and a business that does not exist is a 404.
const PATHS = ['/api', '/api/businesses?q=cafe', '/api/businesses/{id}'];
const PATH_FOR_STATUS: Record<number, string> = {
  400: '/api/businesses?page=0',
  404: '/api/businesses/999999999',
};
// The HTTP status of an API call, as how many chances out of 100.
const STATUSES: [number, number][] = [
  [200, 88],
  [400, 5],
  [404, 5],
  [500, 2],
];

// The day every date counts from (the month starts on a Sunday), and the length of the month.
const START = Date.UTC(2026, 10, 1);
const DAYS = 30;

type Options = {
  seed?: number;
  scale?: number;
  /** Runs last, in the same transaction, so loadSamples can record the load together with the rows. */
  alsoInTransaction?: (tx: Queryable) => Promise<unknown>;
};

/** A small random number generator (mulberry32): the same seed gives the same numbers every time. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  /** A whole number from min to max, both included. */
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(list: readonly T[]) => list[int(0, list.length - 1)];
  const shuffle = <T>(list: readonly T[]) => {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = int(0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  return { next, int, pick, shuffle };
}

/** A moment in November 2026 as text PostgreSQL reads: `day` counts from 0 (1 November), `minute` from midnight. */
const at = (day: number, minute: number) =>
  new Date(START + day * 86_400_000 + minute * 60_000).toISOString();

/**
 * Fills every table that has no real rows. `seed` picks the rows (the same seed, the same rows) and
 * `scale` multiplies how many there are, so a test can make a tiny set. Needs businesses in the
 * database already, and runs in one transaction. Run it once: it adds to whatever is there.
 */
export async function generateData(
  db: Db,
  { seed = 4402, scale = 1, alsoInTransaction }: Options = {},
) {
  const { next, int, pick, shuffle } = random(seed);
  /** A count, scaled, and never below 1. */
  const n = (base: number) => Math.max(1, Math.round(base * scale));

  await db.transaction(async (tx) => {
    const businessIds = shuffle(
      (
        await tx.query<{ id: number }>(
          "select id from business where in_parish and status = 'open' and merged_into_id is null order by id",
        )
      ).map((row) => row.id),
    );
    if (businessIds.length === 0) {
      throw new Error('There are no businesses to build data on. Load the sample rows first.');
    }
    // The next k businesses from the shuffled list, starting again at the front when it runs out.
    let used = 0;
    const take = (k: number) =>
      Array.from({ length: k }, () => businessIds[used++ % businessIds.length]);

    // --- People: the sample person first (if there is one), then about six more of each role.
    if (n(6) * ROLES.length > FIRST_NAMES.length * LAST_NAMES.length) {
      throw new Error('scale is too big: there are not enough different names.');
    }
    const taken = new Set(Object.values(SAMPLE_PEOPLE).map((p) => p.name));
    const people = {} as Record<Role, number[]>;
    for (const role of ROLES) {
      const [sample] = await tx.query<{ id: number }>('select id from account where email = $1', [
        SAMPLE_PEOPLE[role].email,
      ]);
      people[role] = sample ? [sample.id] : [];
      for (let i = 0; i < n(6); i++) {
        let name: string;
        do name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
        while (taken.has(name));
        taken.add(name);
        const [row] = await tx.query<{ id: number }>(
          'insert into account (name, email, role) values ($1, $2, $3) returning id',
          [name, `${name.toLowerCase().replace(' ', '.')}@example.com`, role],
        );
        people[role].push(row.id);
      }
    }
    // Curators decide in turn, so every curator, the sample one too, decides some.
    let deciding = 0;
    const curator = () => people.curator[deciding++ % people.curator.length];

    // --- Contributors' suggestions: some pending, some approved, some rejected.
    for (const contributor of people.contributor) {
      for (let i = 0; i < n(4); i++) {
        // Every third suggestion is a new business, so it names no existing one.
        const isNew = i % 3 === 2;
        const [field, values] = pick(FIXES);
        const proposed: Record<string, string> = isNew
          ? {
              name: `${pick(LAST_NAMES)} ${pick(['Cafe', 'Hardware', 'Salon', 'Bakery'])}`,
              street: pick(FIXES[2][1]),
            }
          : { [field]: pick(values) };
        const day = int(0, 14);
        const created = at(day, int(8 * 60, 18 * 60));
        const roll = next();
        // A new business is never approved here: approving would add a business, and the sample
        // data keeps exactly the parish's rows.
        const status = roll < 0.4 ? 'pending' : roll < 0.75 && !isNew ? 'approved' : 'rejected';
        const decidedBy = status === 'pending' ? null : curator();
        const decidedAt = status === 'pending' ? null : at(day + int(1, 3), int(9 * 60, 17 * 60));
        const businessId = isNew ? null : take(1)[0];
        await tx.query(
          `insert into suggestion (account_id, business_id, proposed, note, status, decided_by_id, decided_at, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            contributor,
            businessId,
            JSON.stringify(proposed),
            next() < 0.5 ? 'I saw this on their sign.' : null,
            status,
            decidedBy,
            decidedAt,
            created,
          ],
        );
        // An approved suggestion has been applied: its fields are on the business.
        if (status === 'approved') {
          await tx.query(
            `update business set phone = coalesce($1, phone), website = coalesce($2, website),
                    street = coalesce($3, street), edited_at = $4 where id = $5`,
            [
              proposed.phone ?? null,
              proposed.website ?? null,
              proposed.street ?? null,
              decidedAt,
              businessId,
            ],
          );
        }
      }
    }

    // --- Owners' claims. Each owner's first claim is approved, so every owner has a business to
    // manage. Each claim is on a different business, so no business has two live claims.
    const unclaimed = shuffle(businessIds);
    for (const owner of people.owner) {
      for (let i = 0; i < n(2); i++) {
        const business = unclaimed.pop();
        if (business === undefined) break;
        const day = int(0, 14);
        const status = i === 0 ? 'approved' : pick(['pending', 'rejected']);
        await tx.query(
          `insert into claim (account_id, business_id, evidence, status, decided_by_id, decided_at, created_at)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [
            owner,
            business,
            pick(EVIDENCE),
            status,
            status === 'pending' ? null : curator(),
            status === 'pending' ? null : at(day + int(1, 3), int(9 * 60, 17 * 60)),
            at(day, int(8 * 60, 18 * 60)),
          ],
        );
        if (status !== 'approved') continue;
        // Open Monday to Friday, and on Saturday for about a third of them. Sunday is closed.
        const opens = int(6, 10) * 60;
        const closes = int(16, 21) * 60;
        const time = (minute: number) => `${String(minute / 60).padStart(2, '0')}:00`;
        for (const weekday of next() < 0.33 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]) {
          await tx.query(
            'insert into business_hours (business_id, weekday, opens_at, closes_at) values ($1, $2, $3, $4)',
            [business, weekday, time(opens), time(weekday === 6 ? opens + 180 : closes)],
          );
        }
        for (const [name, description] of shuffle(SERVICES).slice(0, int(2, 3))) {
          await tx.query(
            'insert into service (business_id, name, description) values ($1, $2, $3)',
            [business, name, description],
          );
        }
      }
    }

    // --- Sellers: a workspace, two or three lead lists, leads at every stage, and notes.
    for (const seller of people.seller) {
      const [workspace] = await tx.query<{ id: number }>(
        'insert into workspace (account_id, name, created_at) values ($1, $2, $3) returning id',
        [seller, 'My leads', at(int(0, 3), 9 * 60)],
      );
      for (const listName of shuffle(LIST_NAMES).slice(0, int(2, 3))) {
        const [list] = await tx.query<{ id: number }>(
          'insert into lead_list (account_id, workspace_id, name, created_at) values ($1, $2, $3, $4) returning id',
          [seller, workspace.id, listName, at(int(3, 6), 10 * 60)],
        );
        // Seven businesses in a list. The stages run in turn from a random one, so a list reaches all six.
        const businesses = take(Math.min(n(7), businessIds.length));
        const firstStage = int(0, STAGES.length - 1);
        for (const [i, business] of businesses.entries()) {
          const day = int(7, 20);
          const [lead] = await tx.query<{ id: number }>(
            `insert into lead (account_id, lead_list_id, business_id, stage, created_at, updated_at)
             values ($1, $2, $3, $4, $5, $6) returning id`,
            [
              seller,
              list.id,
              business,
              STAGES[(firstStage + i) % STAGES.length],
              at(day, 11 * 60),
              at(day + int(0, 9), 15 * 60),
            ],
          );
          for (let k = int(0, 2); k > 0; k--) {
            const noteDay = day + int(0, 9);
            await tx.query(
              'insert into note (account_id, lead_id, body, created_at, updated_at) values ($1, $2, $3, $4, $4)',
              [seller, lead.id, pick(NOTES), at(noteDay, int(12 * 60, 17 * 60))],
            );
          }
        }
      }
    }

    // --- Developers: one or two keys each, and a row for every call over November 2026.
    // The first developer with two keys has the first of them revoked, halfway through the month.
    let revoked = false;
    /** Hex characters from the generator, 8 to a word. */
    const hexFromGenerator = (words = 8) =>
      Array.from({ length: words }, () =>
        Math.floor(next() * 0x1_0000_0000)
          .toString(16)
          .padStart(8, '0'),
      ).join('');
    for (const [d, developer] of people.developer.entries()) {
      for (let k = 0; k < 1 + (d % 2); k++) {
        // The key's look is the one newApiKey makes (src/keys.ts), but it is never stored or shown:
        // anyone with this code could rebuild it, so the stored hash is random hex that no key matches.
        const key = `br_${hexFromGenerator(4)}`;
        const created = int(0, 4);
        const revokedDay = d % 2 === 1 && k === 0 && !revoked ? 14 : null;
        if (revokedDay) revoked = true;
        const [row] = await tx.query<{ id: number }>(
          `insert into api_key (account_id, name, key_hash, key_prefix, created_at, revoked_at)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [
            developer,
            k === 0 ? 'my laptop' : 'production',
            hexFromGenerator(),
            key.slice(0, 8),
            at(created, 9 * 60),
            revokedDay && at(revokedDay, 12 * 60),
          ],
        );
        // A revoked key stops working on its revoked day, so its calls all come before it.
        const lastDay = revokedDay ? revokedDay - 1 : DAYS - 1;
        for (let r = 0; r < n(50); r++) {
          const roll = int(1, 100);
          let sum = 0;
          const status = STATUSES.find(([, chance]) => roll <= (sum += chance))?.[0] ?? 200;
          await tx.query(
            'insert into api_request (api_key_id, path, status, requested_at) values ($1, $2, $3, $4)',
            [
              row.id,
              PATH_FOR_STATUS[status] ?? pick(PATHS).replace('{id}', String(pick(businessIds))),
              status,
              at(int(created, lastDay), int(10 * 60, 23 * 60)),
            ],
          );
        }
      }
    }
    await alsoInTransaction?.(tx);
  });
}
