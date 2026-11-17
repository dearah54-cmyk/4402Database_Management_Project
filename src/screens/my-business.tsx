// My business: an owner claims their business, then keeps its hours and services.
//
//   GET  /my-business                                        the owner's claims, with a link to manage each approved one
//   GET  /my-business/claim?business=:id                     a form asking for evidence that the business is theirs
//   POST /my-business/claim                                  save the claim as pending
//   GET  /my-business/:businessId                            the hours and services (only after a curator approved the claim)
//   POST /my-business/:businessId/hours                      replace all seven days
//   POST /my-business/:businessId/services                   add a service
//   POST /my-business/:businessId/services/:serviceId/delete delete a service
//
// A curator approves claims on /curator. This screen only makes them and shows them. Until a
// claim is approved, the owner cannot change anything about the business.
// claim, business_hours and service have no row-level security, so this screen uses the plain
// database and filters claims by the signed-in owner's id.

import { Hono, type Context } from 'hono';
import type { Role } from '../account.tsx';
import { only } from '../account.tsx';
import { brokenConstraint, type AppEnv } from '../db.ts';
import { Page } from '../page.tsx';

export const title = 'My business';
export const roles: Role[] = ['owner'];

const myBusiness = new Hono<AppEnv>();
export default myBusiness;

// What to tell the owner when the database refuses a row, by constraint name.
const reasons: Record<string, string> = {
  claim_evidence_check: 'Evidence must be 1 to 2000 characters.',
  claim_one_live_per_business:
    'This business already has a claim that is waiting for a curator or already approved.',
  business_hours_opens_before_closes: 'Each day must open before it closes.',
  service_name_check: 'A service name must be 1 to 100 characters.',
  service_name_once: 'This business already has a service with that name.',
  service_description_check: 'A description can be at most 2000 characters.',
};

const reasonFor = (err: unknown): string | undefined => {
  const constraint = brokenConstraint(err);
  return constraint ? reasons[constraint] : undefined;
};

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Claim = { id: number; business_id: number; name: string; status: string; created_at: string };
type Hours = { opens: string; closes: string };
type Service = { id: number; name: string; description: string };

myBusiness.get('/', only('owner'), async (c) => {
  const claims = await c.var.db.query<Claim>(
    `select c.id, c.business_id, b.name, c.status, c.created_at::date::text as created_at
     from claim c join business b on b.id = c.business_id
     where c.account_id = $1
     order by c.created_at desc, c.id desc`,
    [c.var.user!.id],
  );
  return c.html(
    <Page title="My business">
      <p>
        To change a business's hours and services, claim it first. Find it in the{' '}
        <a href="/businesses">directory</a> and press "Claim this business". A curator checks your
        claim, then you can edit.
      </p>
      {claims.length === 0 ? (
        <p>You have not claimed a business yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Business</th>
              <th>Claim</th>
              <th>Sent on</th>
              <th>Manage</th>
            </tr>
          </thead>
          <tbody>
            {claims.map((claim) => (
              <tr>
                <td>
                  <a href={`/businesses/${claim.business_id}`}>{claim.name}</a>
                </td>
                <td>{claim.status}</td>
                <td>{claim.created_at}</td>
                <td>
                  {claim.status === 'approved' && (
                    <a href={`/my-business/${claim.business_id}`}>Hours and services</a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>,
  );
});

/** The business to claim: it must exist and must not be merged into another one. */
async function claimable(c: Context<AppEnv>, id: unknown) {
  if (!/^[0-9]{1,9}$/.test(String(id))) return undefined;
  const [business] = await c.var.db.query<{ id: number; name: string }>(
    'select id, name from business where id = $1 and merged_into_id is null',
    [Number(id)],
  );
  return business;
}

myBusiness.get('/claim', only('owner'), async (c) => {
  const business = await claimable(c, c.req.query('business'));
  if (!business) return c.notFound();
  const [live] = await c.var.db.query<{ status: string }>(
    "select status from claim where business_id = $1 and status in ('pending', 'approved')",
    [business.id],
  );
  return c.html(<ClaimPage business={business} live={live?.status} evidence="" />);
});

myBusiness.post('/claim', only('owner'), async (c) => {
  const form = await c.req.parseBody();
  const business = await claimable(c, form.business_id);
  if (!business) return c.notFound();
  // PostgreSQL refuses a NUL character in text, so drop it.
  const evidence = String(form.evidence ?? '')
    .replaceAll('\0', '')
    .trim();
  try {
    await c.var.db.query(
      'insert into claim (account_id, business_id, evidence) values ($1, $2, $3)',
      [c.var.user!.id, business.id, evidence],
    );
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(<ClaimPage business={business} evidence={evidence} error={reason} />, 422);
  }
  return c.redirect('/my-business', 303);
});

function ClaimPage({
  business,
  live,
  evidence,
  error,
}: {
  business: { id: number; name: string };
  live?: string;
  evidence: string;
  error?: string;
}) {
  return (
    <Page title="Claim a business">
      <h2>{business.name}</h2>
      {live ? (
        <p>This business already has a claim that is {live}, so it cannot be claimed again.</p>
      ) : (
        <form method="post" action="/my-business/claim">
          {error && <p class="error">{error}</p>}
          <input type="hidden" name="business_id" value={String(business.id)} />
          <label>
            How can we tell this business is yours?
            <textarea name="evidence" maxlength={2000} required>
              {evidence}
            </textarea>
          </label>
          <p>
            <button>Send claim</button>
          </p>
        </form>
      )}
      <p>
        <a href={`/businesses/${business.id}`}>Back to the business</a>
      </p>
    </Page>
  );
}

/** The business this owner may manage: they need an approved claim on it. Anyone else gets undefined. */
async function managed(c: Context<AppEnv>) {
  const [business] = await c.var.db.query<{ id: number; name: string }>(
    `select b.id, b.name from claim c join business b on b.id = c.business_id
     where c.account_id = $1 and c.business_id = $2 and c.status = 'approved'`,
    [c.var.user!.id, Number(c.req.param('businessId'))],
  );
  return business;
}

async function readHours(c: Context<AppEnv>, businessId: number): Promise<Hours[]> {
  const rows = await c.var.db.query<{ weekday: number; opens_at: string; closes_at: string }>(
    'select weekday, opens_at, closes_at from business_hours where business_id = $1',
    [businessId],
  );
  // A day with no row is closed. The time inputs want HH:MM, so cut the seconds off.
  return days.map((_, day) => {
    const row = rows.find((r) => r.weekday === day);
    return { opens: row?.opens_at.slice(0, 5) ?? '', closes: row?.closes_at.slice(0, 5) ?? '' };
  });
}

async function managePage(
  c: Context<AppEnv>,
  business: { id: number; name: string },
  extra: { hours?: Hours[]; hoursError?: string; service?: Service; serviceError?: string } = {},
) {
  const services = await c.var.db.query<Service>(
    'select id, name, description from service where business_id = $1 order by name, id',
    [business.id],
  );
  return (
    <ManagePage
      business={business}
      hours={extra.hours ?? (await readHours(c, business.id))}
      hoursError={extra.hoursError}
      services={services}
      draft={extra.service ?? { id: 0, name: '', description: '' }}
      serviceError={extra.serviceError}
    />
  );
}

myBusiness.get('/:businessId{[0-9]{1,9}}', only('owner'), async (c) => {
  const business = await managed(c);
  if (!business) return c.notFound();
  return c.html(await managePage(c, business));
});

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$/;

myBusiness.post('/:businessId{[0-9]{1,9}}/hours', only('owner'), async (c) => {
  const business = await managed(c);
  if (!business) return c.notFound();
  const form = await c.req.parseBody();
  const text = (name: string) => String(form[name] ?? '').trim();
  const hours = days.map((_, day) => ({
    opens: text(`opens_${day}`),
    closes: text(`closes_${day}`),
  }));

  const problem = hours.findIndex(
    (h) =>
      (h.opens === '') !== (h.closes === '') || [h.opens, h.closes].some((t) => t && !TIME.test(t)),
  );
  if (problem >= 0) {
    const error = `${days[problem]}: give an opening and a closing time like 09:00, or leave both empty.`;
    return c.html(await managePage(c, business, { hours, hoursError: error }), 422);
  }
  // Times are zero-padded HH:MM or HH:MM:SS, so padding to HH:MM:SS makes text order time order.
  const late = hours.findIndex(
    (h) => h.opens !== '' && h.opens.padEnd(8, ':00') >= h.closes.padEnd(8, ':00'),
  );
  if (late >= 0) {
    const error = `${days[late]}: open before closing.`;
    return c.html(await managePage(c, business, { hours, hoursError: error }), 422);
  }
  try {
    await c.var.db.transaction(async (tx) => {
      await tx.query('delete from business_hours where business_id = $1', [business.id]);
      for (const [day, h] of hours.entries()) {
        if (!h.opens) continue;
        await tx.query(
          'insert into business_hours (business_id, weekday, opens_at, closes_at) values ($1, $2, $3, $4)',
          [business.id, day, h.opens, h.closes],
        );
      }
    });
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(await managePage(c, business, { hours, hoursError: reason }), 422);
  }
  return c.redirect(`/my-business/${business.id}`, 303);
});

myBusiness.post('/:businessId{[0-9]{1,9}}/services', only('owner'), async (c) => {
  const business = await managed(c);
  if (!business) return c.notFound();
  const form = await c.req.parseBody();
  const text = (name: string) =>
    String(form[name] ?? '')
      .replaceAll('\0', '')
      .trim();
  const service = { id: 0, name: text('name'), description: text('description') };
  try {
    await c.var.db.query(
      'insert into service (business_id, name, description) values ($1, $2, $3)',
      [business.id, service.name, service.description],
    );
  } catch (err) {
    const reason = reasonFor(err);
    if (!reason) throw err;
    return c.html(await managePage(c, business, { service, serviceError: reason }), 422);
  }
  return c.redirect(`/my-business/${business.id}`, 303);
});

myBusiness.post(
  '/:businessId{[0-9]{1,9}}/services/:serviceId{[0-9]{1,9}}/delete',
  only('owner'),
  async (c) => {
    const business = await managed(c);
    if (!business) return c.notFound();
    // Only this business's own services: another business's id finds nothing.
    const deleted = await c.var.db.query(
      'delete from service where id = $1 and business_id = $2 returning id',
      [Number(c.req.param('serviceId')), business.id],
    );
    if (deleted.length === 0) return c.notFound();
    return c.redirect(`/my-business/${business.id}`, 303);
  },
);

function ManagePage({
  business,
  hours,
  hoursError,
  services,
  draft,
  serviceError,
}: {
  business: { id: number; name: string };
  hours: Hours[];
  hoursError?: string;
  services: Service[];
  draft: Service;
  serviceError?: string;
}) {
  return (
    <Page title={business.name}>
      <h2>Hours</h2>
      <form method="post" action={`/my-business/${business.id}/hours`}>
        {hoursError && <p class="error">{hoursError}</p>}
        <p>Leave both times empty for a day you are closed.</p>
        <table>
          <thead>
            <tr>
              <th>Day</th>
              <th>Opens</th>
              <th>Closes</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day, i) => (
              <tr>
                <th scope="row">{day}</th>
                <td>
                  <input
                    type="time"
                    name={`opens_${i}`}
                    value={hours[i].opens}
                    aria-label={`${day} opens`}
                  />
                </td>
                <td>
                  <input
                    type="time"
                    name={`closes_${i}`}
                    value={hours[i].closes}
                    aria-label={`${day} closes`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          <button>Save hours</button>
        </p>
      </form>

      <h2>Services</h2>
      {services.length === 0 ? (
        <p>No services yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Service</th>
              <th>Description</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {services.map((service) => (
              <tr>
                <td>{service.name}</td>
                <td>{service.description}</td>
                <td>
                  <form
                    method="post"
                    action={`/my-business/${business.id}/services/${service.id}/delete`}
                  >
                    <p>
                      <button>Delete</button>
                    </p>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Add a service</h3>
      <form method="post" action={`/my-business/${business.id}/services`}>
        {serviceError && <p class="error">{serviceError}</p>}
        <label>
          Name
          <input name="name" value={draft.name} maxlength={100} required />
        </label>
        <label>
          Description
          <input name="description" value={draft.description} maxlength={2000} />
        </label>
        <p>
          <button>Add service</button>
        </p>
      </form>
      <p>
        <a href={`/businesses/${business.id}`}>See the public page</a> ·{' '}
        <a href="/my-business">Back to my claims</a>
      </p>
    </Page>
  );
}
