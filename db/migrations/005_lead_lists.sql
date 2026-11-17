-- Private lead workspaces: a seller keeps lists of businesses to contact, moves each one
-- from "new" to "won", and writes notes about it.
--
-- Every table here has its own account_id, so the one-line row-level security rule (see
-- CONTRIBUTING.md) hides one seller's rows from every other seller. Each child also points
-- at its parent together with the account_id, so a row can never hang under someone else's
-- parent: a lead cannot sit in another account's list. Deleting a parent deletes its children.

create table workspace (
  id         integer generated always as identity primary key,
  account_id integer not null references account,
  name       text not null check (length(name) between 1 and 100),
  created_at timestamptz not null default now(),
  -- A seller has one workspace of each name, so the first visit can make "My workspace" safely.
  constraint workspace_name_once unique (account_id, name),
  -- Lets a child name the workspace and the account together.
  constraint workspace_id_account_key unique (id, account_id)
);

create table lead_list (
  id           integer generated always as identity primary key,
  account_id   integer not null,
  workspace_id integer not null,
  name         text not null check (length(name) between 1 and 100),
  created_at   timestamptz not null default now(),
  constraint lead_list_name_once unique (workspace_id, name),
  constraint lead_list_id_account_key unique (id, account_id),
  foreign key (workspace_id, account_id) references workspace (id, account_id) on delete cascade
);

create table lead (
  id           integer generated always as identity primary key,
  account_id   integer not null,
  lead_list_id integer not null,
  business_id  integer not null references business,
  stage        text not null default 'new' check (stage in ('new', 'contacted', 'qualified', 'proposal', 'won', 'lost')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint lead_once_per_list unique (lead_list_id, business_id),
  constraint lead_id_account_key unique (id, account_id),
  foreign key (lead_list_id, account_id) references lead_list (id, account_id) on delete cascade
);
comment on column lead.stage is 'where the sale stands, from new to won or lost';
comment on column lead.updated_at is 'the screen sets it to now() when it changes the lead';

create table note (
  id         integer generated always as identity primary key,
  account_id integer not null,
  lead_id    integer not null,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (lead_id, account_id) references lead (id, account_id) on delete cascade
);
comment on column note.updated_at is 'the screen sets it to now() when it changes the note';

-- The screens list a seller's rows by their parent.
create index workspace_account_id on workspace (account_id);
create index lead_business_id on lead (business_id);
create index note_lead_id on note (lead_id);

alter table workspace enable row level security;
create policy workspace_owner on workspace using (account_id = current_setting('app.user_id')::integer);
alter table lead_list enable row level security;
create policy lead_list_owner on lead_list using (account_id = current_setting('app.user_id')::integer);
alter table lead enable row level security;
create policy lead_owner on lead using (account_id = current_setting('app.user_id')::integer);
alter table note enable row level security;
create policy note_owner on note using (account_id = current_setting('app.user_id')::integer);
