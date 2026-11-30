// New this week: open businesses opened in the last 7 days. Anyone may read it.
//
//   GET /new-this-week   the list, newest first. A seller also gets "Save as a lead" on each row,
//                        which posts to /lead-lists/leads as the business page's button does.
//
// An opening date in the future is left out: the curator's Unusual dates page lists those.

import { Hono } from 'hono';
import { asUser, type AppEnv } from '../db.ts';
import { Pager, paging } from '../list.tsx';
import { Page } from '../page.tsx';

type NewBusinessRow = {
  id: number;
  name: string;
  street: string | null;
  zip: string | null;
  industry: string | null;
  opened_on: string | null;
};

type LeadListOption = {
  id: number;
  name: string;
};

export const title = 'New this week';

const newThisWeek = new Hono<AppEnv>();
export default newThisWeek;

newThisWeek.get('/', async (c) => {
  const { page, size, offset } = paging(c);
  const user = c.var.user;
  const isSeller = user?.role === 'seller';

  const found = await c.var.db.query<NewBusinessRow>(
    `select b.id, b.name, b.street, b.zip, i.name as industry, b.opened_on
     from business b
     left join industry i on i.id = b.industry_id
     where b.status = 'open'
       and b.in_parish
       and b.merged_into_id is null
       and b.opened_on between current_date - 7 and current_date
     order by b.opened_on desc, b.name, b.id
     limit $1 offset $2`,
    [size + 1, offset],
  );

  const lists: LeadListOption[] = isSeller
    ? await asUser(c.var.db, user.id, (tx) =>
        tx.query<LeadListOption>('select id, name from lead_list order by name, id'),
      )
    : [];

  const rows = found.slice(0, size);
  const more = found.length > size;

  return c.html(
    <Page title="New this week">
      <p>Open businesses opened in the last 7 days.</p>
      {rows.length === 0 ? (
        <p>No open businesses opened in the last 7 days.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Industry</th>
              <th>Street and ZIP</th>
              <th>Opened</th>
              {isSeller && <th>Lead</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr>
                <td>
                  <a href={`/businesses/${b.id}`}>{b.name}</a>
                </td>
                <td>{b.industry ?? ''}</td>
                <td>{[b.street, b.zip].filter(Boolean).join(', ')}</td>
                <td>{b.opened_on}</td>
                {isSeller && (
                  <td>
                    <form method="post" action="/lead-lists/leads">
                      <input type="hidden" name="business_id" value={String(b.id)} />
                      {lists.length > 0 && (
                        <label>
                          List
                          <select name="lead_list_id">
                            {lists.map((list) => (
                              <option value={String(list.id)}>{list.name}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      <p>
                        <button>Save as a lead</button>
                      </p>
                    </form>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager page={page} more={more} />
      <p>
        <a href="/businesses">Back to all businesses</a>
      </p>
    </Page>,
  );
});
