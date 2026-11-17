# Screens (draft)

What each screen shows, adds, changes and deletes. This is a first draft: fix it, then build from it.

```mermaid
flowchart LR
  curator([Curator]) --> S1["Curator<br/>/curator"]
  contributor([Contributor]) --> S2["Suggest<br/>/suggest"]
  owner([Business owner]) --> S3["My business<br/>/my-business"]
  seller([Seller]) --> S4["Lead lists<br/>/lead-lists"]
  developer([Developer]) --> S5["API keys<br/>/api-keys<br/>(lane 5 builds this one)"]
```

| Screen      | For         | Address        | Shows                                                                        | Adds                                                                              | Changes                                                                | Deletes            | Package |
| ----------- | ----------- | -------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------ | ------- |
| Curator     | Curator     | `/curator`     | `business`, `suggestion`, `claim`, `status_change`, lane 3's duplicates view | A `business` (an approved new business); `status_change` (when a business closes) | A `business` (edit, close, merge); a `suggestion` or `claim` (approve) | -                  | WP5     |
| Suggest     | Contributor | `/suggest`     | The contributor's own `suggestion` rows                                      | A `suggestion`: a new business or a fix                                           | -                                                                      | -                  | WP5     |
| My business | Owner       | `/my-business` | `business`, `claim`, `business_hours`, `service`                             | A `claim`; `business_hours`; `service`                                            | `business_hours`; `service`                                            | A `service`        | WP6     |
| Lead lists  | Seller      | `/lead-lists`  | The seller's `lead_list`, `lead` and `note` rows, and each lead's `business` | A `lead_list`; a `lead`; a `note`                                                 | A `lead`'s stage; a `note`                                             | A `lead`; a `note` | WP6     |
| API keys    | Developer   | `/api-keys`    | The developer's `api_key` rows and their `api_request` count                 | An `api_key`                                                                      | An `api_key` (revoke)                                                  | -                  | WP7     |

Built: the public search, `/businesses` and `/businesses/:id`, open to everyone, signed in or not. It has no editing.

## How a screen is built

- Copy `src/screens/sources.tsx`, the worked example.
- A screen for one role starts with `only('seller')`.
- Private rows go through `asUser()`.

## Decide

- [ ] Is the public search its own screen, and who builds it?
- [ ] What may a signed-out visitor see: the search only, or every business page too?
- [ ] Does a contributor's fix change one field or the whole record?
- [ ] Which stages sit between "new" and "won", and is there a "lost"? The plan names only those two.
- [ ] May an owner edit hours and services before a curator approves the claim?
- [ ] What may each role delete: nothing (close or revoke instead), or its own rows? The Deletes column is a guess.

## Build order

1. Suggest: one form and one table, and the curator needs its rows.
2. Curator, approving suggestions first.
3. Curator, edit and close.
4. Curator, merge: uses lane 3's duplicates view.
5. My business: claim, then hours and services.
6. Lead lists: the one screen with private rows, through `asUser()`.
7. API keys: lane 5 builds it, with the API.
