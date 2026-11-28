# Screens

What each screen shows, adds, changes and deletes. Every screen here is built. Each address is a file in `src/screens/`.

```mermaid
flowchart LR
  visitor([Anyone]) --> N["Numbers<br/>/ and /numbers<br/>the landing page"]
  visitor --> S0["Businesses<br/>/businesses<br/>/businesses/:id"]
  curator([Curator]) --> S1["Curator<br/>/curator"]
  contributor([Contributor]) --> S2["Suggest<br/>/suggest"]
  owner([Business owner]) --> S3["My business<br/>/my-business"]
  seller([Seller]) --> S4["Lead lists<br/>/lead-lists"]
  developer([Developer]) --> S5["API keys<br/>/api-keys"]
  S5 -->|makes a key| API["API<br/>/api"]
  program([Other program]) -->|sends the key| API
  S0 -.->|business page links| S1
  S0 -.-> S2
  S0 -.-> S3
  S0 -.-> S4
  S0 -.-> S5
```

| Screen      | For                             | Address                                                      | Shows                                                                                                                                     | Adds                                                                                      | Changes                                                                                  | Deletes                            |
| ----------- | ------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------- |
| Numbers     | Everyone                        | `/` (goes to `/numbers`), `/numbers`                         | Charts and tiles made from the SQL files in `db/metrics/`, and a search box                                                               | -                                                                                         | -                                                                                        | -                                  |
| Sources     | Everyone reads; curator changes | `/sources`, `/sources/:id`                                   | Where the data comes from (`source`)                                                                                                      | A `source`                                                                                | A `source`                                                                               | A `source`                         |
| Businesses  | Everyone                        | `/businesses`, `/businesses/:id`                             | The search (open businesses unless Include closed businesses is ticked); one business with its hours, services and nearby open businesses | -                                                                                         | -                                                                                        | -                                  |
| Sign in     | Everyone                        | `/sign-in`                                                   | The sample people, grouped by role                                                                                                        | -                                                                                         | -                                                                                        | -                                  |
| Curator     | Curator                         | `/curator`, `/curator/businesses/:id`, `/curator/duplicates` | Pending `suggestion` and `claim` rows, the duplicate pairs, an edit page for each business                                                | A `business` (an approved new one); a `status_change` (when a business closes or reopens) | A `business` (edit, close, reopen, merge); a `suggestion` or `claim` (approve or reject) | -                                  |
| Suggest     | Contributor                     | `/suggest`, `/suggest/new`                                   | The contributor's own `suggestion` rows and what became of them                                                                           | A `suggestion`: a new business or a fix                                                   | -                                                                                        | -                                  |
| My business | Owner                           | `/my-business`, `/my-business/claim`, `/my-business/:id`     | The owner's `claim` rows; `business_hours` and `service` of an approved claim                                                             | A `claim`; `business_hours`; a `service`                                                  | `business_hours` (all seven days at once)                                                | A `service`                        |
| Lead lists  | Seller                          | `/lead-lists`, `/lead-lists/:id`, `/lead-lists/leads/:id`    | The seller's `lead_list`, `lead` and `note` rows, with each lead's `business` and stage counts                                            | A `lead_list`; a `lead` (the business page's button); a `note`                            | A `lead`'s stage; a `note`                                                               | A `lead` (and its notes); a `note` |
| API keys    | Developer                       | `/api-keys`                                                  | The developer's `api_key` rows, their `api_request` counts, and how to call the API                                                       | An `api_key`                                                                              | An `api_key` (revoke)                                                                    | -                                  |
| API         | A program                       | `/api`, `/api/businesses`, `/api/businesses/:id`             | JSON: the endpoint list, the same search as the site, one business                                                                        | An `api_request` row for each call                                                        | -                                                                                        | -                                  |

Open to everyone, signed in or not: Numbers (the landing page), Businesses, Sources (reading only) and Sign in. Every other screen starts with `only('<role>')`, and Sources uses it on each route that changes a source. It sends a signed-out visitor to sign in and answers the wrong role with a 403 page. The API has no menu link and no cookie: it takes a key in the `Authorization: Bearer` header.

A signed-in person sees "What you can do" on a business page, with the link for their role: edit, suggest a fix, claim, save as a lead, or API keys.

## Screenshots

Taken on 2026-11-27 on the full parish data (`npm run import`), at 1280 pixels wide, signed in as the sample account for each role (accounts 1 to 5 on the sign-in page).

| Screen      | Who           | Screenshots                                                                                                                                                                     |
| ----------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Numbers     | Anyone        | [Numbers](screenshots/01-numbers.png)                                                                                                                                           |
| Businesses  | Anyone        | [Search](screenshots/02-businesses-search.png), [a business](screenshots/03-business-page.png), [a business, signed in as a seller](screenshots/17-business-page-signed-in.png) |
| Sources     | Anyone        | [Sources](screenshots/04-sources.png)                                                                                                                                           |
| Sign in     | Anyone        | [Sign in](screenshots/05-sign-in.png)                                                                                                                                           |
| Curator     | 1 Curator     | [Pending work](screenshots/06-curator.png), [duplicates](screenshots/07-curator-duplicates.png), [edit a business](screenshots/08-curator-edit-business.png)                    |
| Suggest     | 2 Contributor | [My suggestions](screenshots/09-suggest.png), [new suggestion](screenshots/10-suggest-new.png)                                                                                  |
| My business | 3 Owner       | [My claims](screenshots/11-my-business.png), [hours and services](screenshots/12-my-business-hours-services.png), [claim a business](screenshots/13-my-business-claim.png)      |
| Lead lists  | 4 Seller      | [My lists](screenshots/14-lead-lists.png), [one list](screenshots/15-lead-list.png), [one lead and its notes](screenshots/16-lead.png)                                          |
| API keys    | 5 Developer   | [API keys](screenshots/18-api-keys.png)                                                                                                                                         |

## How a screen is built

- Copy `src/screens/sources.tsx`, the worked example.
- A screen for one role starts with `only('seller')`.
- Private rows go through `asUser()`.

## Decide

- [ ] Is the public search its own screen, and who builds it? Built: yes. `/businesses` is its own screen and shows no editing.
- [ ] What may a signed-out visitor see: the search only, or every business page too? Built: the search and every business page, with its hours and services.
- [ ] Does a contributor's fix change one field or the whole record? Built: the fields the contributor changed. A suggestion holds only those, and the curator sees each as old value, arrow, new value.
- [ ] Which stages sit between "new" and "won", and is there a "lost"? The plan names only those two. Built: new, contacted, qualified, proposal, won and lost.
- [ ] May an owner edit hours and services before a curator approves the claim? Built: no. Until a curator approves the claim, the owner's page for that business answers 404.
- [ ] What may each role delete: nothing (close or revoke instead), or its own rows? The Deletes column is a guess. Built: a curator deletes only a source (a business is closed or merged, a suggestion or claim rejected), a contributor deletes nothing, a developer revokes, an owner deletes a service, and a seller deletes a lead or a note.

## Built

1. Suggest: one form and one table, and the curator needs its rows.
2. Curator: approve suggestions and claims, edit, close and reopen, merge, and the duplicates page.
3. My business: claim, then hours and services.
4. Lead lists: the one screen with private rows, through `asUser()`.
5. API keys and the API: keys, and the three JSON addresses.
6. The business page, with a link for each role.
