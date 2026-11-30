# Screens

What each screen shows, adds, changes and deletes. Every screen is built. Each address is a file in `src/screens/`.

| Screen        | For                                 | Address                                                                            | Shows                                                                                                                                     | Adds                                                                                      | Changes                                                                                                 | Deletes                            |
| ------------- | ----------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Numbers       | Everyone                            | `/` (goes to `/numbers`), `/numbers`                                               | Charts and tiles made from the SQL files in `db/metrics/`, and a search box                                                               | -                                                                                         | -                                                                                                       | -                                  |
| Sources       | Everyone reads; curator changes     | `/sources`, `/sources/:id`                                                         | Where the data comes from (`source`)                                                                                                      | A `source`                                                                                | A `source`                                                                                              | A `source`                         |
| Businesses    | Everyone                            | `/businesses`, `/businesses/:id`                                                   | The search (open businesses unless Include closed businesses is ticked); one business with its hours, services and nearby open businesses | -                                                                                         | -                                                                                                       | -                                  |
| Industries    | Everyone                            | `/industries`, `/industries/:id`                                                   | Each industry that has open businesses, with its count; the open businesses in one industry                                               | -                                                                                         | -                                                                                                       | -                                  |
| ZIPs          | Everyone                            | `/zips`, `/zips/:zip`                                                              | Every ZIP code with its count of open businesses; the open businesses in one ZIP code                                                     | -                                                                                         | -                                                                                                       | -                                  |
| New this week | Everyone; a seller also saves leads | `/new-this-week`                                                                   | Open businesses that opened in the last 7 days                                                                                            | A `lead` (a seller's Save as a lead button)                                               | -                                                                                                       | -                                  |
| Sign in       | Everyone                            | `/sign-in`                                                                         | The sample people, grouped by role                                                                                                        | -                                                                                         | -                                                                                                       | -                                  |
| Curator       | Curator                             | `/curator`, `/curator/businesses/:id`, `/curator/duplicates`, `/curator/odd-dates` | Pending `suggestion` and `claim` rows, the duplicate pairs, businesses with unusual dates, an edit page for each business                 | A `business` (an approved new one); a `status_change` (when a business closes or reopens) | A `business` (edit, close, reopen, merge, correct dates); a `suggestion` or `claim` (approve or reject) | -                                  |
| Suggest       | Contributor                         | `/suggest`, `/suggest/new`                                                         | The contributor's own `suggestion` rows and what became of them                                                                           | A `suggestion`: a new business or a fix                                                   | -                                                                                                       | -                                  |
| My business   | Owner                               | `/my-business`, `/my-business/claim`, `/my-business/:id`                           | The owner's `claim` rows; `business_hours` and `service` of an approved claim                                                             | A `claim`; `business_hours`; a `service`                                                  | `business_hours` (all seven days at once)                                                               | A `service`                        |
| Lead lists    | Seller                              | `/lead-lists`, `/lead-lists/:id`, `/lead-lists/leads/:id`                          | The seller's `lead_list`, `lead` and `note` rows, with each lead's `business` and stage counts                                            | A `lead_list`; a `lead` (the button on a business page and on New this week); a `note`    | A `lead`'s stage; a `note`                                                                              | A `lead` (and its notes); a `note` |
| API keys      | Developer                           | `/api-keys`                                                                        | The developer's `api_key` rows, their `api_request` counts, and how to call the API                                                       | An `api_key`                                                                              | An `api_key` (revoke)                                                                                   | -                                  |
| API           | A program                           | `/api`, `/api/businesses`, `/api/businesses/:id`                                   | JSON: the endpoint list, the same search as the site, one business                                                                        | An `api_request` row for each call                                                        | -                                                                                                       | -                                  |

Open to everyone, signed in or not: Numbers (the landing page), Businesses, Industries, ZIPs, New this week, Sources (reading only) and Sign in.

Industries, ZIPs and New this week count what the Businesses search shows: open businesses in the parish, without merged duplicates.

Every other screen starts with `only('<role>')`. Sources uses it on each route that changes a source. It sends a signed-out visitor to sign in and answers the wrong role with a 403 page.

The API has no menu link and no cookie. It takes a key in the `Authorization: Bearer` header.

A signed-in person sees "What you can do" on a business page, with the link for their role: edit, suggest a fix, claim, save as a lead, or API keys.

## Screenshots

Taken on 2026-11-27 (the curator's pending work and unusual dates, Industries, ZIPs and New this week on 2026-11-30) on the full parish data (`npm run import`), at 1280 pixels wide, signed in as the sample account for each role (accounts 1 to 5 on the sign-in page).

| Screen        | Who           | Screenshots                                                                                                                                                                                                             |
| ------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Numbers       | Anyone        | [Numbers](screenshots/01-numbers.png)                                                                                                                                                                                   |
| Businesses    | Anyone        | [Search](screenshots/02-businesses-search.png), [a business](screenshots/03-business-page.png), [a business, signed in as a seller](screenshots/17-business-page-signed-in.png)                                         |
| Industries    | Anyone        | [Industries](screenshots/20-industries.png), [one industry](screenshots/21-industry.png)                                                                                                                                |
| ZIPs          | Anyone        | [ZIP codes](screenshots/22-zips.png), [one ZIP code](screenshots/23-zip.png)                                                                                                                                            |
| New this week | 4 Seller      | [New this week](screenshots/24-new-this-week.png)                                                                                                                                                                       |
| Sources       | Anyone        | [Sources](screenshots/04-sources.png)                                                                                                                                                                                   |
| Sign in       | Anyone        | [Sign in](screenshots/05-sign-in.png)                                                                                                                                                                                   |
| Curator       | 1 Curator     | [Pending work](screenshots/06-curator.png), [duplicates](screenshots/07-curator-duplicates.png), [edit a business](screenshots/08-curator-edit-business.png), [unusual dates](screenshots/19-curator-unusual-dates.png) |
| Suggest       | 2 Contributor | [My suggestions](screenshots/09-suggest.png), [new suggestion](screenshots/10-suggest-new.png)                                                                                                                          |
| My business   | 3 Owner       | [My claims](screenshots/11-my-business.png), [hours and services](screenshots/12-my-business-hours-services.png), [claim a business](screenshots/13-my-business-claim.png)                                              |
| Lead lists    | 4 Seller      | [My lists](screenshots/14-lead-lists.png), [one list](screenshots/15-lead-list.png), [one lead and its notes](screenshots/16-lead.png)                                                                                  |
| API keys      | 5 Developer   | [API keys](screenshots/18-api-keys.png)                                                                                                                                                                                 |

## How a screen is built

- Copy `src/screens/sources.tsx`, the worked example.
- A screen for one role starts with `only('seller')`.
- Private rows go through `asUser()`.

## Decide

- [ ] Is the public search its own screen? Built: yes. `/businesses` shows no editing.
- [ ] What may a signed-out visitor see? Built: the search and every business page, with its hours and services.
- [ ] Does a contributor's fix change one field or the whole record? Built: the changed fields only. A suggestion holds only those fields, and the curator sees each as old value, arrow, new value.
- [ ] Which stages sit between "new" and "won", and is there a "lost"? Built: new, contacted, qualified, proposal, won and lost.
- [ ] May an owner edit hours and services before the claim is approved? Built: no. Until a curator approves the claim, the owner's page for that business answers 404.
- [ ] What may each role delete? Built: a curator deletes only a source (a business is closed or merged, a suggestion or claim rejected). A contributor deletes nothing, a developer revokes a key, an owner deletes a service, and a seller a lead or a note.

## Built

1. Suggest: one form and one table, and the curator needs its rows.
2. Curator: approve suggestions and claims, edit, close and reopen, merge, and the duplicates page.
3. My business: claim, then hours and services.
4. Lead lists: the one screen with private rows, through `asUser()`.
5. API keys and the API: keys, and the three JSON addresses.
6. The business page, with a link for each role.
