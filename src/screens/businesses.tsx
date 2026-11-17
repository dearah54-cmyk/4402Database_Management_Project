// Businesses: the public directory. Anyone may search it and read a business, signed in or not.
//
//   GET /businesses       the search: name, industry, ZIP, boxes to include closed businesses and
//                         businesses outside the parish, and ?near=<business id>&miles=<1 to 25> for
//                         businesses close to one. It shows open businesses unless the closed box is ticked.
//   GET /businesses/:id   one business, with everything we hold about it, the businesses near it,
//                         and, for a signed-in person, a link to what their role can do with it
//
// Nobody edits here. Each role's own screen does that, and the business page links to it.
// The search itself is in src/search.ts, which the API and the command line share.

import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import type { Role } from '../account.tsx';
import type { AppEnv } from '../db.ts';
import { editable, labels } from '../business-fields.tsx';
import { Pager, paging } from '../list.tsx';
import { Page } from '../page.tsx';
import { searchBusinesses, type BusinessRow } from '../search.ts';

type Industry = {
  id: number;
  naics_code: string;
  name: string | null;
  group_name: string | null;
};

export const title = 'Businesses';

const businesses = new Hono<AppEnv>();
export default businesses;

businesses.get('/', async (c) => {
  const { q, page, size, offset } = paging(c);
  // Only digits count in the ZIP box, and the industry is an id from the select; anything else is no filter.
  const zip = (c.req.query('zip') ?? '').replace(/\D/g, '').slice(0, 5);
  const industryText = c.req.query('industry') ?? '';
  const industry = /^[0-9]{1,9}$/.test(industryText) ? Number(industryText) : undefined;
  const outside = c.req.query('outside') === 'on';
  const closed = c.req.query('closed') === 'on';

  // ?near= is the id of a business that has a point. Any other value, or a business with no
  // point, is no filter. ?miles= is a whole number from 1 to 25, and 1 when it is missing.
  const nearText = c.req.query('near') ?? '';
  const [center] = /^[0-9]{1,9}$/.test(nearText)
    ? await c.var.db.query<{ id: number; name: string; latitude: number; longitude: number }>(
        'select id, name, latitude, longitude from business where id = $1 and latitude is not null',
        [Number(nearText)],
      )
    : [];
  const miles = Math.min(25, Math.max(1, Math.floor(Number(c.req.query('miles'))) || 1));

  const { rows, more } = await searchBusinesses(
    c.var.db,
    {
      q,
      industry,
      zip,
      outside,
      // The website shows open businesses unless asked; the API and the command line show every status.
      open: !closed,
      near: center && { lat: center.latitude, lon: center.longitude, miles },
    },
    { size, offset },
  );
  const industries = await c.var.db.query<Industry>(
    'select id, naics_code, name, group_name from industry order by group_name is null, group_name, name is null, name, naics_code',
  );
  const groupOf = new Map(industries.map((i) => [i.naics_code, i.group_name]));
  return c.html(
    <Page title="Businesses">
      <p>
        Every business registered in East Baton Rouge Parish. Open businesses show unless you tick
        Include closed businesses.
      </p>
      <form method="get" data-form="filters">
        {center && (
          <div>
            <input type="hidden" name="near" value={String(center.id)} />
            <label>
              Miles from {center.name}
              <input name="miles" type="number" min="1" max="25" value={String(miles)} />
            </label>
            <p>
              <a href={withoutNear(c.req.url)}>Search everywhere again</a>
            </p>
          </div>
        )}
        <label>
          Name
          <input type="search" name="q" value={q} placeholder="Search by name" />
        </label>
        <label>
          Industry
          <select name="industry">
            <option value="">Any industry</option>
            {groups(industries).map(([group, list]) => (
              <optgroup label={group}>
                {list.map((i) => (
                  <option value={String(i.id)} selected={i.id === industry}>
                    {i.name ?? `NAICS ${i.naics_code}`}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          ZIP code
          <input name="zip" value={zip} inputmode="numeric" maxlength={5} placeholder="70802" />
        </label>
        <fieldset>
          <label>
            <input name="closed" type="checkbox" checked={closed} />
            Include closed businesses
          </label>
          <label>
            <input name="outside" type="checkbox" checked={outside} />
            Include businesses outside the parish
          </label>
        </fieldset>
        <p>
          <button>Search</button>
        </p>
      </form>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Industry</th>
            <th>Street and ZIP</th>
            <th>Status</th>
            <th>Opened</th>
            {center && <th>Miles</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr>
              <td>
                <a href={`/businesses/${b.id}`}>{b.name}</a>
              </td>
              <td>
                {b.industry ??
                  groupOf.get(b.naics_code ?? '') ??
                  (b.naics_code && `NAICS ${b.naics_code}`)}
              </td>
              <td>{[b.street, b.zip].filter(Boolean).join(', ')}</td>
              <td>
                <span data-status={b.status}>{b.status}</span>
              </td>
              <td>{b.opened_on}</td>
              {center && <td>{b.miles?.toFixed(2)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p>No businesses found.</p>}
      <Pager page={page} more={more} />
    </Page>,
  );
});

type Detail = BusinessRow & {
  legal_name: string | null;
  closed_on: string | null;
  group_name: string | null;
  city: string | null;
  state: string | null;
  address_id: string | null;
  phone: string | null;
  website: string | null;
  home_based: boolean | null;
  has_alcohol_licence: boolean | null;
  in_parish: boolean;
  account_number: string | null;
  merged_into_id: number | null;
  merged_name: string | null;
  source_name: string;
  source_homepage: string;
  attribution: string;
};

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
businesses.get('/:id{[0-9]{1,9}}', async (c) => {
  const [b] = await c.var.db.query<Detail>(
    `select b.*, i.name as industry, i.naics_code, i.group_name,
            s.name as source_name, s.homepage as source_homepage, s.attribution,
            m.name as merged_name
     from business b
     join source s on s.id = b.source_id
     left join industry i on i.id = b.industry_id
     left join business m on m.id = b.merged_into_id
     where b.id = $1`,
    [Number(c.req.param('id'))],
  );
  if (!b) return c.notFound();
  // The 10 closest other businesses within a mile. The business is its own nearest, so ask for 11.
  // A business outside the parish looks among its own kind: outside ones are hidden by default.
  // Closed neighbours are left out, as they are from the search page that "See all nearby" opens.
  const nearby =
    b.latitude === null || b.longitude === null
      ? undefined
      : (
          await searchBusinesses(
            c.var.db,
            {
              outside: !b.in_parish,
              open: true,
              near: { lat: b.latitude, lon: b.longitude, miles: 1 },
            },
            { size: 11, offset: 0 },
          )
        ).rows
          .filter((other) => other.id !== b.id)
          .slice(0, 10);
  const hours = await c.var.db.query<{ weekday: number; opens_at: string; closes_at: string }>(
    'select weekday, opens_at, closes_at from business_hours where business_id = $1',
    [b.id],
  );
  const services = await c.var.db.query<{ name: string; description: string }>(
    'select name, description from service where business_id = $1 order by name, id',
    [b.id],
  );
  const user = c.var.user;
  const yesNo = (value: boolean | null) => (value === null ? '' : value ? 'Yes' : 'No');
  const fields: [string, Child][] = [
    ['Status', <span data-status={b.status}>{b.status}</span>],
    ['Legal name', b.legal_name],
    ['Opened', b.opened_on],
    ['Closed', b.closed_on],
    [
      'Industry',
      b.naics_code && [b.naics_code, b.industry, b.group_name].filter(Boolean).join(', '),
    ],
    ['Street', b.street],
    ['City', b.city],
    ['State', b.state],
    ['ZIP', b.zip],
    ['In the parish', yesNo(b.in_parish)],
    ['Address id', b.address_id],
    [
      'Map',
      b.latitude !== null && b.longitude !== null && (
        <a
          href={`https://www.openstreetmap.org/?mlat=${b.latitude}&mlon=${b.longitude}#map=18/${b.latitude}/${b.longitude}`}
        >
          OpenStreetMap
        </a>
      ),
    ],
    ['Phone', b.phone],
    // A stored website is only a link when it starts with http:// or https://.
    [
      'Website',
      b.website && /^https?:\/\//i.test(b.website) ? (
        <a href={b.website}>{b.website}</a>
      ) : (
        b.website
      ),
    ],
    ['Home-based', yesNo(b.home_based)],
    ['Alcohol licence', yesNo(b.has_alcohol_licence)],
    ['Account number', b.account_number],
  ];
  // Only fields with a value get a row. The ones a contributor can fill in, and that are empty, go in one line.
  const known = fields.filter(
    ([, value]) => value !== null && value !== '' && value !== false && value !== undefined,
  );
  const notKnown = editable
    .filter((f) => (f === 'industry' ? b.naics_code : b[f]) === null)
    .map((f) => labels[f]);
  return c.html(
    <Page title={b.name}>
      {b.merged_into_id && (
        <p>
          Merged into <a href={`/businesses/${b.merged_into_id}`}>{b.merged_name}</a>.
        </p>
      )}
      <table>
        <tbody>
          {known.map(([label, value]) => (
            <tr>
              <th scope="row">{label}</th>
              <td>{value}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">Source</th>
            <td>
              {/* Safe only because the database keeps homepage to http(s)://. */}
              <a href={b.source_homepage}>{b.source_name}</a>
              {b.attribution && <small> {b.attribution}</small>}
            </td>
          </tr>
        </tbody>
      </table>
      {notKnown.length > 0 && <p>Not known yet: {notKnown.join(', ')}.</p>}
      {(hours.length > 0 || services.length > 0) && (
        <>
          <h2>Hours and services</h2>
          {hours.length > 0 && (
            <table>
              <tbody>
                {weekdays.map((day, i) => {
                  const open = hours.find((h) => h.weekday === i);
                  return (
                    <tr>
                      <th scope="row">{day}</th>
                      <td>
                        {open ? `${clock(open.opens_at)} to ${clock(open.closes_at)}` : 'Closed'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {services.length > 0 && (
            <ul>
              {services.map((s) => (
                <li>
                  {s.name}
                  {s.description && `: ${s.description}`}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {/* A merged business has no role links: the screens they lead to answer 404 for it. */}
      {user && !b.merged_into_id && (
        <>
          <h2>What you can do</h2>
          {actions[user.role](b.id)}
        </>
      )}
      {nearby && (
        <>
          <h2>Nearby</h2>
          {nearby.length === 0 ? (
            <p>No other open businesses within 1 mile.</p>
          ) : (
            <ul>
              {nearby.map((other) => (
                <li>
                  <a href={`/businesses/${other.id}`}>{other.name}</a>
                  {other.street && `, ${other.street}`} (
                  {other.miles! < 0.01 ? 'same address' : `${other.miles?.toFixed(2)} miles`})
                </li>
              ))}
            </ul>
          )}
          <p>
            <a href={`/businesses?near=${b.id}&miles=1${b.in_parish ? '' : '&outside=on'}`}>
              See all nearby
            </a>
          </p>
        </>
      )}
      <p>
        <a href="/businesses">Back to search</a>
      </p>
    </Page>,
  );
});

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A time as the database gives it, '17:30:00', in the way people say it here: '5:30 PM'. */
function clock(time: string): string {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** What each role can do with a business, and where. The role's own screen does the work. */
const actions: Record<Role, (id: number) => Child> = {
  curator: (id) => (
    <p>
      <a href={`/curator/businesses/${id}`}>Edit, close or merge</a>
    </p>
  ),
  contributor: (id) => (
    <p>
      <a href={`/suggest/new?business=${id}`}>Suggest a fix</a>
    </p>
  ),
  owner: (id) => (
    <p>
      <a href={`/my-business/claim?business=${id}`}>Claim this business</a>
    </p>
  ),
  seller: (id) => (
    <form method="post" action="/lead-lists/leads">
      <input type="hidden" name="business_id" value={String(id)} />
      <p>
        <button>Save as a lead</button>
      </p>
    </form>
  ),
  // The API wants a key in a header, which a link cannot send, so this shows the address instead.
  developer: (id) => (
    <p>
      From the API: <code>GET /api/businesses/{id}</code> with your key (see{' '}
      <a href="/api-keys">API keys</a>).
    </p>
  ),
};

/** This address with the distance filter taken off, and every other filter kept, back on page 1. */
function withoutNear(url: string): string {
  const params = new URL(url).searchParams;
  for (const name of ['near', 'miles', 'page']) params.delete(name);
  return `?${params}`;
}

/**
 * The industries grouped by group name, in order; a code with no group goes under "Other".
 * Codes only the Business dataset uses have no name; they sit last in their group, shown as "NAICS <code>" (the results column shows their group's name instead).
 */
function groups(industries: Industry[]): [string, Industry[]][] {
  const byGroup = new Map<string, Industry[]>();
  for (const i of industries) {
    const group = i.group_name ?? 'Other';
    byGroup.set(group, [...(byGroup.get(group) ?? []), i]);
  }
  return [...byGroup];
}
