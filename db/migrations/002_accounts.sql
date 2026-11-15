-- An account is a person who signs in. Its role decides which screens it may use.
create table account (
  id    integer generated always as identity primary key,
  name  text not null check (length(name) between 1 and 100),
  email text not null unique check (email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  role  text not null check (role in ('curator', 'contributor', 'owner', 'seller', 'developer'))
);
comment on column account.role is 'what the person may do: it decides which screens they can use';

-- Private rows. A private table, such as a seller's leads, keeps one account's
-- rows hidden from every other account. The website does that by running a
-- private request as the database role app_user (see asUser in src/db.ts). A
-- table opts in with a row-level security policy. The policy tells PostgreSQL
-- which rows the signed-in account may see and change.
--
-- app_user may read and change rows in every table, existing and future, except
-- schema_migrations, and may not create or drop anything. A role belongs to the
-- whole server, not to one schema, so npm run reset keeps it. That is why it is
-- created only if it does not exist yet.
do $$
begin
  if not exists (select from pg_roles where rolname = 'app_user') then
    create role app_user;
  end if;
end
$$;

-- On a hosted server the account that runs migrations is not a superuser, and PostgreSQL
-- only lets it switch to a role it is a member of.
grant app_user to current_user;
grant usage on schema public to app_user;
grant select, insert, update, delete on all tables in schema public to app_user;
alter default privileges in schema public grant select, insert, update, delete on tables to app_user;
revoke all on schema_migrations from app_user;
