// Sign in as one of the sample people. There are no passwords yet: anyone who can open the
// site can sign in as anyone. That is fine while the site only runs on your own computer
// (the server only listens on 127.0.0.1). Before it goes online it needs real sign-in (a
// password or GitHub) and a signed cookie (setSignedCookie in hono/cookie).

import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { findAccount, type Account, type Role } from '../account.tsx';
import type { AppEnv, Db } from '../db.ts';
import { Page } from '../page.tsx';

// The groups on the page, in this order, with the heading for each.
const GROUPS: [Role, string][] = [
  ['curator', 'Curators'],
  ['contributor', 'Contributors'],
  ['owner', 'Owners'],
  ['seller', 'Sellers'],
  ['developer', 'Developers'],
];

const signIn = new Hono<AppEnv>();
export default signIn;

signIn.get('/', async (c) => c.html(await signInPage(c.var.db, c.var.user)));

signIn.post('/', async (c) => {
  const account = await findAccount(c.var.db, String((await c.req.parseBody()).account ?? ''));
  if (!account) {
    return c.html(await signInPage(c.var.db, c.var.user, 'There is no such account.'), 422);
  }
  setCookie(c, 'account', String(account.id), { httpOnly: true, sameSite: 'Lax', path: '/' });
  return c.redirect('/', 303);
});

signIn.post('/out', (c) => {
  deleteCookie(c, 'account', { path: '/' });
  return c.redirect('/sign-in', 303);
});

async function signInPage(db: Db, user?: Account, error?: string) {
  const accounts = await db.query<Account>('select id, name, role from account order by id');
  return (
    <Page title="Sign in">
      {error && <p class="error">{error}</p>}
      <p>{user ? `You are signed in as ${user.name} (${user.role}).` : 'Nobody is signed in.'}</p>
      {accounts.length === 0 ? (
        <p>There are no accounts yet. Run npm run reset to load the sample people.</p>
      ) : (
        <form method="post" action="/sign-in">
          {GROUPS.map(([role, heading]) => {
            // The oldest account of a role is the sample person, so it comes first.
            const group = accounts.filter((account) => account.role === role);
            return (
              group.length > 0 && (
                <>
                  <h2>{heading}</h2>
                  {group.map((account) => (
                    <p>
                      <button name="account" value={account.id}>
                        {account.name} ({account.role})
                      </button>
                    </p>
                  ))}
                </>
              )
            );
          })}
        </form>
      )}
    </Page>
  );
}
