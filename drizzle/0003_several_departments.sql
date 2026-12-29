-- The other departments someone works in, besides their main one (department_id). They can update those SOPs too.
alter table people add column also_in text[] not null default '{}';
alter table invites add column also_in text[] not null default '{}';
