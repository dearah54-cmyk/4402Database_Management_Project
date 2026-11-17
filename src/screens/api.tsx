// The JSON API, for other programs. There is no menu link: a developer makes a key on /api-keys.
//
//   GET /api                    the list of endpoints and what they take
//   GET /api/businesses         the same search as the website
//   GET /api/businesses/:id     one business
//
// Every call needs the header  Authorization: Bearer <key>.  A missing, unknown or revoked key
// gets a 401. Every call made with a working key leaves one api_request row, even one that fails.
// Everything here answers in JSON, never in an HTML page. Keys are kept as hashes (src/keys.ts).

import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../db.ts';
import { hashApiKey } from '../keys.ts';
import { searchBusinesses } from '../search.ts';

const PAGE_SIZE = 50;

const api = new Hono<AppEnv>();
export default api;

// The API is not a signed-in person, so it reads and writes with the plain db.query, which sees every key.
api.use('*', async (c, next) => {
  const sent = /^Bearer (\S+)$/i.exec(c.req.header('authorization') ?? '');
  if (!sent) {
    return c.json(
      {
        error: 'Send your key in the Authorization header, like this: Authorization: Bearer br_...',
      },
      401,
    );
  }
  const [key] = await c.var.db.query<{ id: number; revoked_at: string | null }>(
    'select id, revoked_at from api_key where key_hash = $1',
    [hashApiKey(sent[1])],
  );
  if (!key) return c.json({ error: 'That key is not one we know.' }, 401);
  if (key.revoked_at) return c.json({ error: 'That key has been revoked. Make a new one.' }, 401);

  await next();

  // The answer is decided by now. Record it with the path as it was asked, query included.
  const url = new URL(c.req.url);
  await c.var.db.query('insert into api_request (api_key_id, path, status) values ($1, $2, $3)', [
    key.id,
    url.pathname + url.search,
    c.res.status,
  ]);
});

// Hono runs this for an error thrown by any route here, so a crash is JSON too.
api.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Something went wrong on our side.' }, 500);
});

api.get('/', (c) =>
  c.json({
    endpoints: [
      {
        path: '/api/businesses',
        about:
          'Search businesses, 50 to a page. Results come with "page" and "next", the address of the next page or null.',
        parameters: {
          q: 'part of the name; case does not matter',
          industry: 'an industry id, a whole number',
          zip: 'the start of a ZIP code, 1 to 5 digits',
          outside:
            'true to include businesses outside the parish; false (the default) leaves them out',
          near: 'a business id: only businesses close to it, nearest first, each with "miles"',
          miles: 'how close, a number above 0 and up to 25 (default 1); only with near',
          page: 'a whole number from 1 (default 1)',
        },
      },
      {
        path: '/api/businesses/{id}',
        about:
          'One business, with its industry and its source. A merged business says what it was merged into.',
        parameters: {},
      },
    ],
  }),
);

/** A 400 that names the parameter at fault. */
class BadParameter extends Error {}
const bad = (name: string, why: string) => new BadParameter(`${name} ${why}`);

/** The value of ?name=, or undefined when it is missing or empty. */
const param = (c: Context, name: string) => c.req.query(name) || undefined;

/** A whole number of 1 to 9 digits, so it fits a PostgreSQL integer. */
function wholeNumber(name: string, value: string): number {
  if (!/^[0-9]{1,9}$/.test(value)) throw bad(name, 'must be a whole number of 1 to 9 digits.');
  return Number(value);
}

api.get('/businesses', async (c) => {
  try {
    const q = param(c, 'q');
    const industryText = param(c, 'industry');
    const zip = param(c, 'zip');
    const outsideText = param(c, 'outside');
    const nearText = param(c, 'near');
    const milesText = param(c, 'miles');
    const pageText = param(c, 'page');

    const industry = industryText === undefined ? undefined : wholeNumber('industry', industryText);
    if (zip !== undefined && !/^[0-9]{1,5}$/.test(zip)) throw bad('zip', 'must be 1 to 5 digits.');
    if (outsideText !== undefined && outsideText !== 'true' && outsideText !== 'false') {
      throw bad('outside', 'must be true or false.');
    }
    const page = pageText === undefined ? 1 : wholeNumber('page', pageText);
    if (page < 1) throw bad('page', 'must be 1 or more.');

    let near;
    if (milesText !== undefined && nearText === undefined) {
      throw bad('miles', 'only works together with near.');
    }
    if (nearText !== undefined) {
      const [center] = await c.var.db.query<{ latitude: number; longitude: number }>(
        'select latitude, longitude from business where id = $1 and latitude is not null',
        [wholeNumber('near', nearText)],
      );
      if (!center) throw bad('near', 'must be the id of a business that has a location.');
      const miles = milesText === undefined ? 1 : Number(milesText);
      // Number('') is 0 and Number(' 5') is 5, so check the text as well.
      if (!/^[0-9]+(\.[0-9]+)?$/.test(milesText ?? '1') || !(miles > 0 && miles <= 25)) {
        throw bad('miles', 'must be a number above 0 and up to 25.');
      }
      near = { lat: center.latitude, lon: center.longitude, miles };
    }

    const { rows, more } = await searchBusinesses(
      c.var.db,
      { q, industry, zip, outside: outsideText === 'true', near },
      { size: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
    );
    const nextUrl = new URL(c.req.url);
    nextUrl.searchParams.set('page', String(page + 1));
    return c.json({ results: rows, page, next: more ? nextUrl.href : null });
  } catch (err) {
    if (err instanceof BadParameter) return c.json({ error: err.message }, 400);
    throw err;
  }
});

type Detail = {
  id: number;
  name: string;
  legal_name: string | null;
  status: string;
  opened_on: string | null;
  closed_on: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  in_parish: boolean;
  address_id: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  website: string | null;
  home_based: boolean | null;
  has_alcohol_licence: boolean | null;
  account_number: string | null;
  naics_code: string | null;
  industry_name: string | null;
  group_name: string | null;
  merged_into_id: number | null;
  merged_name: string | null;
  source_name: string;
  source_homepage: string;
  attribution: string;
};

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
api.get('/businesses/:id{[0-9]{1,9}}', async (c) => {
  const [b] = await c.var.db.query<Detail>(
    `select b.id, b.name, b.legal_name, b.status, b.opened_on, b.closed_on, b.street, b.city, b.state,
            b.zip, b.in_parish, b.address_id, b.latitude, b.longitude, b.phone, b.website,
            b.home_based, b.has_alcohol_licence, b.account_number, b.merged_into_id,
            i.naics_code, i.name as industry_name, i.group_name, m.name as merged_name,
            s.name as source_name, s.homepage as source_homepage, s.attribution
     from business b
     join source s on s.id = b.source_id
     left join industry i on i.id = b.industry_id
     left join business m on m.id = b.merged_into_id
     where b.id = $1`,
    [Number(c.req.param('id'))],
  );
  if (!b) return c.json({ error: 'There is no business with that id.' }, 404);
  const { naics_code, industry_name, group_name, merged_into_id, merged_name, ...fields } = b;
  const { source_name, source_homepage, attribution, ...business } = fields;
  return c.json({
    ...business,
    industry: naics_code && { naics_code, name: industry_name, group_name },
    merged_into: merged_into_id && { id: merged_into_id, name: merged_name },
    source: { name: source_name, homepage: source_homepage, attribution },
  });
});

// Anything else under /api is a 404 in JSON, after the key check above.
api.all('*', (c) =>
  c.json({ error: 'There is no such address in this API. GET /api lists them.' }, 404),
);
