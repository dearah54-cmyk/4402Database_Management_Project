// API keys: a developer makes keys for the JSON API (src/screens/api.tsx) and revokes them here.
//
//   GET  /api-keys             the developer's keys with their usage, a form to make one, how to call the API
//   POST /api-keys             make a key and show it once
//   POST /api-keys/:id/revoke  stop a key working (its history stays)
//
// Only the key's hash is stored (src/keys.ts), so the whole key can be shown just once, right
// after it is made. Keys are read and changed through asUser(), so a developer sees only their
// own; another developer's key id is a 404.

import { Hono } from 'hono';
import { only, type Role } from '../account.tsx';
import { asUser, brokenConstraint, type AppEnv } from '../db.ts';
import { newApiKey } from '../keys.ts';
import { Page } from '../page.tsx';

type Key = {
  id: number;
  name: string;
  key_prefix: string;
  made: string;
  revoked: string | null;
  calls: number;
  calls_this_week: number;
};

export const title = 'API keys';
export const roles: Role[] = ['developer'];

const apiKeys = new Hono<AppEnv>();
export default apiKeys;

apiKeys.use('*', only('developer'));

apiKeys.get('/', async (c) => c.html(await keysPage(c.var.db, c.var.user!.id, c.req.url)));

apiKeys.post('/', async (c) => {
  const user = c.var.user!;
  const name = String((await c.req.parseBody()).name ?? '')
    .replaceAll('\0', '')
    .trim();
  const made = newApiKey();
  try {
    await asUser(c.var.db, user.id, (tx) =>
      tx.query(
        'insert into api_key (account_id, name, key_hash, key_prefix) values ($1, $2, $3, $4)',
        [user.id, name, made.hash, made.prefix],
      ),
    );
  } catch (err) {
    if (brokenConstraint(err) !== 'api_key_name_check') throw err;
    return c.html(
      await keysPage(c.var.db, user.id, c.req.url, 'Name must be 1 to 100 characters.'),
      422,
    );
  }
  // The key must not be kept by the browser or a proxy: this page is the only time it is shown.
  c.header('Cache-Control', 'no-store');
  return c.html(
    <Page title="Your new key">
      <p>
        Your key <strong>{name}</strong> is:
      </p>
      <pre>
        <code>{made.key}</code>
      </pre>
      <p>Copy it now. It will not be shown again. We keep only a scrambled form of it.</p>
      <p>
        <a href="/api-keys">Back to your keys</a>
      </p>
    </Page>,
  );
});

// {1,9}: every id fits in a PostgreSQL integer, so a longer number is a 404, not a database error.
apiKeys.post('/:id{[0-9]{1,9}}/revoke', async (c) => {
  const user = c.var.user!;
  const id = Number(c.req.param('id'));
  // Another developer's key is hidden from asUser, so it looks the same as a key that does not exist.
  const [key] = await asUser(c.var.db, user.id, async (tx) => {
    const revoked = await tx.query(
      'update api_key set revoked_at = now() where id = $1 and revoked_at is null returning id',
      [id],
    );
    if (revoked.length > 0) return [{ done: true }];
    return tx.query<{ done: boolean }>('select false as done from api_key where id = $1', [id]);
  });
  if (!key) return c.notFound();
  if (key.done) return c.redirect('/api-keys', 303);
  return c.html(await keysPage(c.var.db, user.id, c.req.url, 'That key was already revoked.'));
});

async function keysPage(
  db: AppEnv['Variables']['db'],
  accountId: number,
  url: string,
  message?: string,
) {
  // The row-level rule on api_request hides other developers' calls, so the counts are this developer's own.
  const keys = await asUser(db, accountId, (tx) =>
    tx.query<Key>(
      `select k.id, k.name, k.key_prefix,
              to_char(k.created_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as made,
              to_char(k.revoked_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as revoked,
              count(r.id) as calls,
              count(r.id) filter (where r.requested_at > now() - interval '7 days') as calls_this_week
       from api_key k
       left join api_request r on r.api_key_id = k.id
       group by k.id
       order by k.id desc`,
    ),
  );
  const origin = new URL(url).origin;
  return (
    <Page title="API keys">
      <p>A key lets a program read Biz-Radar's businesses as JSON.</p>
      {message && <p class="error">{message}</p>}
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Starts with</th>
            <th>Made (UTC)</th>
            <th>Revoked (UTC)</th>
            <th>Calls in total</th>
            <th>Calls in the last 7 days</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr>
              <td>{k.name}</td>
              <td>
                <code>{k.key_prefix}</code>
              </td>
              <td>{k.made}</td>
              <td>{k.revoked}</td>
              <td>{k.calls}</td>
              <td>{k.calls_this_week}</td>
              <td>
                {!k.revoked && (
                  <form
                    method="post"
                    action={`/api-keys/${k.id}/revoke`}
                    onsubmit="return confirm('Revoke this key? It stops working at once.')"
                  >
                    <p>
                      <button>Revoke</button>
                    </p>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {keys.length === 0 && <p>You have no keys yet.</p>}
      <h2>Make a key</h2>
      <form method="post" action="/api-keys">
        <label>
          Name, so you can tell your keys apart
          <input name="name" maxlength={100} placeholder="my laptop" required />
        </label>
        <p>
          <button>Make key</button>
        </p>
      </form>
      <h2>How to call the API</h2>
      <p>Send your key in the Authorization header. Ask for a page of businesses:</p>
      <pre>
        <code>
          curl -H "Authorization: Bearer br_your_key_here" "{origin}/api/businesses?q=cafe&zip=708"
        </code>
      </pre>
      <p>
        Or for one business, by its id: <code>{origin}/api/businesses/1</code>. Call{' '}
        <code>{origin}/api</code> for the list of everything you can ask, and every search
        parameter.
      </p>
    </Page>
  );
}
