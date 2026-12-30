-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Copyright (c) 2026 Cascadia PLM LLC
--
-- Cascadia PLM: have the eight problems that v0.7.0 closes already left a mark in this database?
-- See docs/deployment/upgrading.md, "Upgrading to v0.7.0 — programs, change orders and connections".
--
-- IT ONLY READS. Everything runs in one read-only transaction: PostgreSQL itself refuses any write,
-- and nothing is left behind when it ends. People can go on working while it runs.
--
-- HOW TO RUN IT (needs the program psql, version 11 or newer):
--   psql "postgresql://USER:PASSWORD@SERVER:5432/DATABASE" -f scripts/upgrade/v0.7.0-damage-check.sql > result.txt
-- or, where Cascadia and its database run with docker compose, in the folder of the compose file:
--   docker compose exec -T postgres psql -U postgres -d cascadia < v0.7.0-damage-check.sql > result.txt
--   * Use the address of the database itself, not of a connection pooler such as PgBouncer.
--   * If the address in your settings (DATABASE_URL) ends in ?max=20 or similar, leave that part
--     out: psql does not know it and stops with an error.
--   * Open result.txt in an editor with line wrapping switched off.
--
-- WHEN: after installing v0.7.0. The advice below counts on it. It may be run again any time.
\set ON_ERROR_STOP on
\set QUIET on
\pset pager off
\pset footer on
-- How long after a release a line may still be written as part of that release
\if :{?grace}
\else
  \set grace '5 seconds'
\endif

-- Two answers that several checks need.
-- "orders": every change order, and whether it is open, released or cancelled now
\set orders 'orders as (select co.id, co.item_number, co.created_by, case when wi.id is null then ''not started'' when wi.completed_at is null then ''open'' when exists (select 1 from jsonb_array_elements(coalesce(nullif(wi.instance_states, ''null''), wd.definition -> ''states'')) s where s ->> ''id'' = wi.current_state and s ->> ''finalKind'' = ''release'') then ''released'' else ''cancelled'' end as is_now from items co left join workflow_instances wi on wi.item_id = co.id left join workflow_definitions wd on wd.id = wi.workflow_definition_id where co.item_type = ''ChangeOrder'')'
-- "insiders": who may open which program today, as a member or with a role that reaches every program
\set insiders 'insiders as (select program_id, user_id from program_members union select p.id, ur.user_id from programs p cross join user_roles ur join roles r on r.id = ur.role_id where r.permissions -> ''programs'' ? ''manage'')'

begin transaction isolation level repeatable read read only;

\echo '======================================================================================='
\echo 'Cascadia PLM: have the eight critical problems already left a mark in this database?'
\echo '======================================================================================='
\echo 'The eight problems, as this report numbers them:'
\echo '  1  People could change or move designs of a program they cannot open.'
\echo '  2  A change order could change items of somebody else''s program.'
\echo '  3  The structure of a released design could be changed without a change order.'
\echo '  4  The AI design engine could write more than the person using it may.'
\echo '  5  An import could change more than the person importing may.'
\echo '  6  Many people saving at the same moment could freeze the application.'
\echo '  7  Releasing one change order could undo what another one had released.'
\echo '  8  A cloned design got lines of old revisions and of change orders that were not released.'
\echo
\echo 'How to read it'
\echo '  * Every row is something to LOOK AT, not proof that somebody did something wrong.'
\echo '    "(0 rows)" means that this check found nothing.'
\echo '  * Each check says what a row means, what to do, and when a row is no damage at all.'
\echo '  * A summary with the number of rows is at the very end.'
\echo '  * The report names people by e-mail address. Pass it on only to those who need it.'
\echo
\echo 'Words used below'
\echo '  released version  what everybody works from. Only the release of a change order may change it.'
\echo '  copy              a change order never edits the released version: it edits a copy of its own,'
\echo '                    which becomes the next released version when the change order is released.'
\echo '  draft             an item that has never been released.'
\echo '  line              one row of a parts list, or a link to a document or a requirement.'
\echo
\echo 'What cannot be found, because the old version kept no record of it'
\echo '  * who READ something of a program they cannot open;'
\echo '  * that a design was taken out of its design family;'
\echo '  * who moved or renamed a design. Checks 12 and 13 can only name designs worth a question; from'
\echo '    the new version on, every move of a design to another program is recorded;'
\echo '  * a line that was DELETED from a released revision;'
\echo '  * what the design engine wrote, as such: its parts look like anybody''s work (checks 4 and 7'
\echo '    show the lines it added to released content);'
\echo '  * the freezing of problem 6, which leaves nothing in the database.'

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '1a. Items of ANOTHER design on a change order (problem 2)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the change order (or workspace) works in one design, but holds an item of'
\echo '                    another one.'
\echo 'What to do:         "open": ask who put it there, then take the item off the change order. This'
\echo '                    never changes the item itself. Until it is off, nothing of this change order'
\echo '                    can be released.'
\echo '                    * If the change order has been submitted, return it to its first state (Draft)'
\echo '                      before you do that.'
\echo '                    * If the item is checked out (last column), that person can take it off'
\echo '                      directly. Otherwise an administrator cancels the checkout'
\echo '                      (POST /api/v1/items/ITEM-ID/cancel-checkout, naming the branch) and then takes'
\echo '                      the item off. Cancelling the whole change order also ends every checkout on it.'
\echo '                    * An item in a workspace is taken out by the owner of the workspace.'
\echo '                    "cancelled": nothing, it changed nothing. "released": see 1b.'
\echo 'When it is nothing: the item was moved to another design while a change order was working on it.'
with :orders
select coalesce(o.item_number, b.name) as "change order",
       case when not coalesce(b.is_archived, false) then 'open' else coalesce(o.is_now, 'closed') end as "is now",
       bd.code as "works in design", i.item_number as item, idz.code as "design of the item", idp.name as "program of the item",
       case bi.change_type when 'added' then 'new' when 'modified' then 'changed' when 'deleted' then 'deleted' else 'not changed' end as "the item was",
       u.email as "change order by", hu.email as "checked out by"
from branch_items bi
join branches b on b.id = bi.branch_id and b.branch_type <> 'main'
join designs bd on bd.id = b.design_id
join items i on i.id = coalesce(bi.current_item_id, bi.base_item_id)
join designs idz on idz.id = i.design_id
left join programs idp on idp.id = idz.program_id
left join orders o on o.id = b.change_order_item_id
left join users u on u.id = coalesce(o.created_by, b.created_by)
left join users hu on hu.id = bi.checked_out_by
where i.design_id <> b.design_id
  and (not coalesce(b.is_archived, false) or bi.change_type is not null)
order by 2, 1, i.item_number;
\set n1a :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '1b. Items of another design that a change order has already RELEASED (problem 2)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   this revision of the item was released from the change order of another'
\echo '                    design, so the people responsible for the item may not know about it.'
\echo 'What to do:         ask the owner of the item''s design to compare this revision with the one'
\echo '                    before it. If the change is not wanted, put it right with a new change order'
\echo '                    in that design.'
\echo 'When it is nothing: the item was moved to its present design after this release.'
select co.item_number as "change order", bd.code as "works in design", i.item_number as item, i.revision, i.name as "name now",
       idz.code as "design of the item", idp.name as "program of the item", u.email as "released by", to_char(c.created_at, 'YYYY-MM-DD HH24:MI') as "released on"
from item_versions v
join commits c on c.id = v.commit_id and c.change_order_item_id is not null
join branches b on b.id = c.branch_id and b.branch_type = 'main'
join items co on co.id = c.change_order_item_id
join designs bd on bd.id = c.design_id
join items i on i.id = v.item_id and i.design_id <> c.design_id
join designs idz on idz.id = i.design_id
left join programs idp on idp.id = idz.program_id
left join users u on u.id = c.created_by
order by c.created_at, i.item_number;
\set n1b :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '2. Items on a change order, listed by somebody who does not belong to their program (problem 2)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the person who put the item on the change order cannot open the program the'
\echo '                    item belongs to.'
\echo 'What to do:         "open" or "not started": ask the person, and take the item off the change'
\echo '                    order if it does not belong there (1a says how). "released": ask the owner of'
\echo '                    the item''s design to look at what the change order changed. "cancelled":'
\echo '                    nothing.'
\echo 'When it is nothing: the person belonged to the program at that time and has left it since, or'
\echo '                    the design was moved to another program later. Only today''s members are'
\echo '                    known. (If the design was moved, see check 12.)'
with :orders, :insiders
select o.item_number as "change order", o.is_now as "is now", i.item_number as item, i.revision, d.code as "design of the item",
       p.name as "program of the item", u.email as "listed by", to_char(a.created_at, 'YYYY-MM-DD HH24:MI') as "listed on"
from change_order_affected_items a
join orders o on o.id = a.change_order_id
join items i on i.id = a.affected_item_id
join designs d on d.id = i.design_id
join programs p on p.id = d.program_id
left join users u on u.id = a.created_by
where not exists (select 1 from insiders m where m.program_id = d.program_id and m.user_id = a.created_by)
order by a.created_at, i.item_number;
\set n2 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '3. Designs that belong to no program (problem 1)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   everybody who can sign in can open this design and all that is in it.'
\echo 'What to do:         if it is not meant for everybody, an administrator puts it back into its'
\echo '                    program: open the design, edit it, choose the program.'
\echo 'When it is nothing: a design that is really meant for everybody, or a trial. Shared libraries'
\echo '                    belong here and are left out.'
select d.code as design, d.name, d.design_type as type, case when d.is_archived then 'yes' else 'no' end as archived,
       cu.email as "created by", uu.email as "last changed by", to_char(d.updated_at, 'YYYY-MM-DD HH24:MI') as "last changed on"
from designs d
left join users cu on cu.id = d.created_by
left join users uu on uu.id = d.updated_by
where d.program_id is null and d.design_type <> 'Library'
order by d.updated_at desc nulls last;
\set n3 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '4. Lines that came into a released revision AFTER its release (problems 3, 4 and 5)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the parts list or the links of a released revision were changed without a'
\echo '                    change order.'
\echo 'What to do:         ask the person named. If the line is wrong, take it out with a change order,'
\echo '                    which gives the next revision. If it is right, make that next revision'
\echo '                    anyway, so that the change has a release of its own. Whoever has already'
\echo '                    built from this revision should know that its content has changed.'
\echo 'When it is nothing: an administrator used the override on purpose, for example in an import. A row'
\echo '                    also stays here after you have put the assembly right: it is about the revision'
\echo '                    named in it, which keeps its content.'
\echo 'Not covered:        revisions that an import brought in as already released.'
with released as (
  select iv.item_id, min(c.created_at) as released_at
  from item_versions iv
  join commits c on c.id = iv.commit_id and c.change_order_item_id is not null
  join branches b on b.id = c.branch_id and b.branch_type = 'main'
  group by iv.item_id)
select p.item_number as assembly, p.revision, d.code as design,
       case r.relationship_type when 'BOM' then 'part' when 'SATISFIES' then 'requirement' when 'Document' then 'document' else 'link' end as "line to a",
       t.item_number as item, r.quantity, u.email as "added by",
       to_char(rel.released_at, 'YYYY-MM-DD HH24:MI') as "released on", to_char(greatest(r.created_at, t.created_at), 'YYYY-MM-DD HH24:MI') as "added on"
from item_relationships r
join released rel on rel.item_id = r.source_id
join items p on p.id = r.source_id
join items t on t.id = r.target_id
 and (r.created_at > rel.released_at + :'grace'::interval
      -- an old line pointed at a copy that did not exist yet when the revision was released
      or (t.usage_of is not null and t.created_at > rel.released_at + :'grace'::interval))
left join designs d on d.id = p.design_id
left join users u on u.id = case when t.created_at > r.created_at then t.created_by else r.created_by end
where p.item_type <> 'ChangeOrder' and r.relationship_type in ('BOM', 'Document', 'SATISFIES', 'Reference')
order by greatest(r.created_at, t.created_at), p.item_number, t.item_number;
\set n4 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '5. Lines that a release changed although nobody had changed them (problem 7)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   between two released revisions this line changed, but no edit of it is'
\echo '                    recorded on the change order that released the second one. That is what it'
\echo '                    looks like when a release undoes the work of a colleague.'
\echo 'What to do:         compare the two revisions with the person who released the change order. If'
\echo '                    the change was not intended, put the line right with a new change order.'
\echo 'When it is nothing: somebody replaced a line by bringing in a part of another design. Cascadia'
\echo '                    does not write that down as an edit of the line. It shows as two rows of the'
\echo '                    same assembly: "the line is gone" and "the line is new or back".'
with rel as (
  select distinct on (iv.item_id) iv.item_id, i.master_id, i.design_id, i.item_number, i.revision, c.created_at, c.change_order_item_id
  from item_versions iv
  join commits c on c.id = iv.commit_id and c.change_order_item_id is not null
  join branches b on b.id = c.branch_id and b.branch_type = 'main'
  join items i on i.id = iv.item_id
  order by iv.item_id, c.created_at),
seq as (
  select *, lag(item_id) over w as prev_id, lag(revision) over w as prev_rev
  from rel window w as (partition by design_id, master_id order by created_at)),
line as (  -- a part and the design's own copy of that part count as the same child
  select r.source_id, r.relationship_type as type, coalesce(def.master_id, t.master_id) as child, min(t.item_number) as child_number,
         sum(nullif(r.quantity::text, '')::numeric) as qty,
         string_agg(coalesce(r.reference_designator, ''), ',' order by r.reference_designator) as des
  from item_relationships r
  join items t on t.id = r.target_id
  left join items def on def.id = t.usage_of
  where r.relationship_type in ('BOM', 'Document', 'SATISFIES', 'Reference')
  group by 1, 2, 3),
moved as (
  select s.item_id, o.type, o.child, o.child_number, o.qty as before, o.des as des_before, n.qty as after, n.des as des_after, n.child is null as gone, false as back
  from seq s
  join line o on o.source_id = s.prev_id
  left join line n on n.source_id = s.item_id and n.child = o.child and n.type = o.type
  where n.child is null or n.qty is distinct from o.qty or n.des <> o.des
  union all
  select s.item_id, n.type, n.child, n.child_number, null, null, n.qty, n.des, false, true
  from seq s
  join line n on n.source_id = s.item_id
  where s.prev_id is not null
    and not exists (select 1 from line o where o.source_id = s.prev_id and o.child = n.child and o.type = n.type)),
decided as materialized (  -- what a person added, removed or changed on the change order itself
  select distinct b.change_order_item_id, i.master_id, coalesce(f.old_value ->> 'targetItemNumber', f.new_value ->> 'targetItemNumber') as child_number,
         case when f.field_name ~ 'quantity' then nullif(f.old_value ->> 'quantity', '')::numeric end as from_qty
  from item_field_changes f
  join item_versions v on v.id = f.item_version_id
  join items i on i.id = v.item_id
  join commits c on c.id = v.commit_id
  join branches b on b.id = c.branch_id and b.change_order_item_id is not null
  where f.field_name ~ '_(added|removed|changed|updated)$')
select s.item_number as assembly, d.code as design, s.prev_rev || ' -> ' || s.revision as revisions,
       case m.type when 'BOM' then 'part' when 'SATISFIES' then 'requirement' when 'Document' then 'document' else 'link' end as "line to a",
       m.child_number as item,
       case when m.gone then 'the line is gone'
            when m.back then 'the line is new or back'
            else concat_ws('; ',
              case when m.after is distinct from m.before then concat('quantity ', coalesce(trim_scale(m.before)::text, 'empty'), ' became ', coalesce(trim_scale(m.after)::text, 'empty')) end,
              case when m.des_after <> m.des_before then concat('reference designators ', coalesce(nullif(m.des_before, ''), 'empty'), ' became ', coalesce(nullif(m.des_after, ''), 'empty')) end) end as "what happened",
       co.item_number as "change order", u.email as "released by", to_char(s.created_at, 'YYYY-MM-DD HH24:MI') as "released on"
from moved m
join seq s on s.item_id = m.item_id
left join designs d on d.id = s.design_id
left join items co on co.id = s.change_order_item_id
left join commits rc on rc.change_order_item_id = s.change_order_item_id and rc.design_id = s.design_id and rc.created_at = s.created_at
left join users u on u.id = rc.created_by
where not exists (select 1 from decided x
                  where x.change_order_item_id = s.change_order_item_id and x.master_id = s.master_id and x.child_number = m.child_number
                    and (x.from_qty is null or m.before is null or x.from_qty = m.before))
order by s.created_at, s.item_number, m.child_number;
\set n5 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '6. Copies on a change order that are only half saved (problem 7)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   somebody brought the change order up to date ("pull from main" or "rebase")'
\echo '                    and the old version saved the result only in part. The old version could not'
\echo '                    edit this copy, and a release leaves it out until it has been saved again.'
\echo 'What to do:         the person who has the item checked out (last column; if nobody has, whoever'
\echo '                    checks it out) opens it on the change order, compares it with what was meant,'
\echo '                    saves it and checks it in. Saving completes the copy. If that person is not'
\echo '                    available, note down what the copy says, let an administrator cancel the'
\echo '                    checkout, check the item out again and enter the change once more.'
\echo 'When it is nothing: never, as long as the change order is open.'
with :orders
select coalesce(o.item_number, b.name) as "change order", d.code as design, i.item_number as item, i.name as "name in the copy", u.email as "checked out by"
from branch_items bi
join branches b on b.id = bi.branch_id and b.branch_type <> 'main' and not coalesce(b.is_archived, false)
join items i on i.id = bi.current_item_id
left join orders o on o.id = b.change_order_item_id
left join designs d on d.id = b.design_id
left join users u on u.id = bi.checked_out_by
where bi.change_type is null and i.revision like '-_%' and coalesce(o.is_now, 'open') in ('open', 'not started')
order by 1, i.item_number;
\set n6 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '7. Released assemblies with a line to an item that was never released (problems 2, 3 and 5)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the item exists only as the copy of a change order, so the line leads'
\echo '                    nowhere for everybody who reads the released parts list.'
\echo 'What to do:         the last column says it, depending on what became of that change order.'
\echo '                    Releasing that change order alone does not repair the line: it goes on'
\echo '                    pointing at the old copy until it is replaced.'
\echo 'When it is nothing: never.'
with :orders
select p.item_number as assembly, p.revision, d.code as design, t.item_number as "never released item",
       coalesce(dr.item_number || ' (' || dr.is_now || ')', 'none any more') as "drafted on",
       case when now_released.revision is not null
              then 'on one new change order, delete this line and add ' || now_released.item_number || ' ' || now_released.revision || ' in its place'
            when dr.is_now in ('open', 'not started')
              then 'release ' || dr.item_number || ' and run this check again, or delete this line on a new change order'
            else 'delete this line on a new change order; the item will never be released' end as "what to do"
from item_relationships r
join items p on p.id = r.source_id and p.revision not like '-%' and not coalesce(p.is_deleted, false)
join items t on t.id = r.target_id and t.revision like '-_%'
join branch_items bi on bi.current_item_id = p.id
join branches b on b.id = bi.branch_id and b.branch_type = 'main'
left join designs d on d.id = p.design_id
left join lateral (
  select o.item_number, o.is_now
  from branch_items cbi
  join branches cb on cb.id = cbi.branch_id
  join orders o on o.id = cb.change_order_item_id
  where cbi.current_item_id = t.id
  order by (o.is_now = 'open') desc
  limit 1) dr on true
left join lateral (
  select n.item_number, n.revision
  from items n
  where n.master_id = t.master_id and n.is_current and n.revision not like '-%' and not coalesce(n.is_deleted, false)
  limit 1) now_released on true
order by p.item_number, t.item_number;
\set n7 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '8. Parts of another design copied into a released design without a change order (problem 3)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   after the first release of this design somebody brought in a part of another'
\echo '                    design, and the draft went straight among what everybody sees.'
\echo 'What to do:         if the design needs the part, release it with a change order. If not, check it'
\echo '                    out on a change order, delete it there and release that change order. If'
\echo '                    check 4 names the part too, take that line out on the same change order.'
\echo 'When it is nothing: an administrator used the override on purpose. Programs that protect only'
\echo '                    released items are left out: drafts are allowed there.'
with first_release as (
  select b.design_id, min(c.created_at) as released_at
  from commits c
  join branches b on b.id = c.branch_id and b.branch_type = 'main'
  where c.change_order_item_id is not null
  group by b.design_id)
select d.code as design, i.item_number as "copied part", i.name, sd.code as "copied from design", u.email as "copied by", to_char(i.created_at, 'YYYY-MM-DD HH24:MI') as "copied on"
from items i
join designs d on d.id = i.design_id
join first_release f on f.design_id = d.id and i.created_at > f.released_at
left join programs p on p.id = d.program_id
left join items s on s.id = i.usage_of
left join designs sd on sd.id = s.design_id
left join users u on u.id = i.created_by
where i.usage_of is not null and i.revision = '-' and not coalesce(i.is_deleted, false)
  and coalesce(p.settings ->> 'branchProtectionScope', 'design') <> 'released-items'
  and not exists (select 1 from branch_items bi join branches b on b.id = bi.branch_id where b.branch_type <> 'main' and bi.current_item_id = i.id)
order by i.created_at, i.item_number;
\set n8 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '9. Change orders that can be neither submitted nor cancelled (not one of the eight)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   turning a workspace into a change order did not start its approval. Its page'
\echo '                    shows no buttons for it; the work on it is safe, but stuck.'
\echo 'What to do:         ask whoever looks after the server to send the request in the last two'
\echo '                    columns, signed in as somebody who may change the change order. After that it'
\echo '                    behaves like any other. Deleting it instead throws the work away.'
\echo 'When it is nothing: a change order that some other program wrote into the database as a record of'
\echo '                    the past.'
select co.item_number as "change order", co.name as title, co.state, u.email as "created by",
       'POST /api/v1/change-orders/' || co.id || '/workflow' as request,
       coalesce('{"workflowDefinitionId":"' || (cfg.config -> 'lifecyclesByChangeType' ->> x.change_type) || '"}',
                'no approval is set up for ' || x.change_type || ': Admin > Item Types > ChangeOrder') as "request body"
from items co
join change_orders x on x.item_id = co.id
left join item_type_configs cfg on cfg.item_type = 'ChangeOrder' and cfg.is_active
left join workflow_definitions wd on wd.id::text = cfg.config -> 'lifecyclesByChangeType' ->> x.change_type
left join users u on u.id = co.created_by
where not coalesce(co.is_deleted, false)
  and not exists (select 1 from workflow_instances wi where wi.item_id = co.id)
  and not exists (select 1 from jsonb_array_elements(wd.definition -> 'states') s where s ->> 'name' = co.state and (s ->> 'isFinal')::boolean)
order by co.created_at;
\set n9 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '10. Drafts that were changed on a change order AND outside it (related to problem 7)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   while a change order was working on its copy of this draft, somebody changed'
\echo '                    the draft itself. The old version overwrote that change at the release. The'
\echo '                    new one does not: it refuses to release and shows the item as a conflict on'
\echo '                    the change order.'
\echo 'What to do:         open both side by side and enter in the copy whatever should stay of the change'
\echo '                    made outside. Then answer the conflict on the Conflicts tab with Keep ours and'
\echo '                    release.'
\echo 'When it is nothing: the copy has the change already, because somebody entered it or brought the'
\echo '                    change order up to date afterwards. The conflict, if there is one, still has to'
\echo '                    be answered once.'
with :orders,
copy as (  -- the change order's own changed copy of an item that was a draft when it was taken
  select b.change_order_item_id, bi.base_item_id, i.item_number, b.design_id, min(c.created_at) as copied_at
  from branch_items bi
  join branches b on b.id = bi.branch_id and b.branch_type <> 'main' and not coalesce(b.is_archived, false)
  join items i on i.id = bi.base_item_id and i.revision = '-' and i.is_current and not coalesce(i.is_deleted, false)
  join item_versions v on v.item_id = bi.current_item_id
  join commits c on c.id = v.commit_id and c.branch_id = b.id
  where bi.change_type in ('modified', 'deleted') and bi.current_item_id <> bi.base_item_id
  group by 1, 2, 3, 4)
select coalesce(o.item_number, 'a workspace') as "change order", d.code as design, k.item_number as draft,
       string_agg(distinct f.field_name, ', ') as "changed outside it", string_agg(distinct u.email, ', ') as "changed by", to_char(max(c.created_at), 'YYYY-MM-DD HH24:MI') as "last changed on"
from copy k
join item_versions v on v.item_id = k.base_item_id and v.change_type <> 'added'
join commits c on c.id = v.commit_id and c.created_at > k.copied_at
join branches mb on mb.id = c.branch_id and mb.branch_type = 'main'
left join item_field_changes f on f.item_version_id = v.id
left join orders o on o.id = k.change_order_item_id
left join designs d on d.id = k.design_id
left join users u on u.id = c.created_by
where coalesce(o.is_now, 'open') in ('open', 'not started')
group by 1, 2, 3
order by 1, 3;
\set n10 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '11. Change orders with work in a design that is not on their list of designs'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the change order changed items of a design that its page does not show. A'
\echo '                    release takes the designs from that list, so this work is left out of it.'
\echo '                    Only a program talking to Cascadia directly could get a change order there.'
\echo 'What to do:         "open" or "not started": add the design to the change order with "Add'
\echo '                    Design", BEFORE it is released. "released": the work was left out. If it is'
\echo '                    still wanted, do it again on a new change order.'
\echo 'When it is nothing: the work on that design was not meant to be released.'
with :orders
select o.item_number as "change order", o.is_now as "is now", d.code as design, count(*) as "changed items",
       (array_agg(i.item_number order by i.item_number))[1] as "for example", u.email as "change order by"
from branch_items bi
join branches b on b.id = bi.branch_id and b.branch_type <> 'main'
join orders o on o.id = b.change_order_item_id and o.is_now <> 'cancelled'
join designs d on d.id = b.design_id
join items i on i.id = coalesce(bi.current_item_id, bi.base_item_id)
left join users u on u.id = o.created_by
where bi.change_type is not null
  and not exists (select 1 from change_order_designs cd where cd.change_order_id = o.id and cd.design_id = b.design_id)
group by o.item_number, o.is_now, d.code, u.email
order by 2, 1;
\set n11 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '12. To look at: designs worked on by people from outside their program (problem 1)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   people who do not belong to the design''s program have worked in it. That is'
\echo '                    what a design looks like that was moved into a program it does not belong to.'
\echo 'What to do:         ask yourself for each design: is this the right program? If not, an'
\echo '                    administrator moves it back (open the design, edit it, choose the program).'
\echo 'When it is nothing: very often. People leave programs, and designs are moved for good reasons.'
with :insiders
select d.code as design, d.name, p.name as "program now", count(distinct c.created_by) as "outsiders who worked in it", min(cu.email) as "for example",
       uu.email as "last changed by", to_char(d.updated_at, 'YYYY-MM-DD HH24:MI') as "last changed on"
from designs d
join programs p on p.id = d.program_id
join branches b on b.design_id = d.id
join commits c on c.branch_id = b.id
join users cu on cu.id = c.created_by
left join users uu on uu.id = d.updated_by
where not exists (select 1 from insiders m where m.program_id = d.program_id and m.user_id = c.created_by)
group by d.id, p.name, uu.email
order by d.code;
\set n12 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '13. To look at: designs last changed by somebody from outside their program (problem 1)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the last change to the design''s own data (name, code, description, program,'
\echo '                    archived or not) was made by somebody who cannot open its program.'
\echo 'What to do:         check that name, code and description are right, and ask the person.'
\echo 'When it is nothing: the person has left the program since.'
with :insiders
select d.code as design, d.name, p.name as "program now", u.email as "last changed by", to_char(d.updated_at, 'YYYY-MM-DD HH24:MI') as "last changed on"
from designs d
join programs p on p.id = d.program_id
join users u on u.id = d.updated_by
where not exists (select 1 from insiders m where m.program_id = d.program_id and m.user_id = d.updated_by)
order by d.updated_at desc;
\set n13 :ROW_COUNT
\echo
\echo '---------------------------------------------------------------------------------------'
\echo '14. Cloned designs that differ from what was cloned (problem 8)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   the clone was made by the old version and holds something the source did not'
\echo '                    show at the time: a line of an earlier revision or of a change order that was'
\echo '                    not released, a line that leads back into the source design, an earlier'
\echo '                    version of a file beside the current one, or a requirement without its parent.'
\echo 'What to do:         compare the item with the same item of the source design and correct it in the'
\echo '                    clone: directly while it is a draft, with a change order once it is released.'
\echo '                    If nobody has worked in the clone yet, clone the design again instead.'
\echo 'When it is nothing: somebody changed the line on purpose shortly after the clone was made. And where'
\echo '                    the last column says "a draft", the source item was not released when it was cloned'
\echo '                    and may have been changed since: ask first.'
with clones as (
  select d.id, d.code, d.created_at, d.created_by, s.id as source_id, s.code as source_code
  from designs d join designs s on s.id = d.clone_source_design_id),
-- every item a clone was made with, and the version of the source item it is a copy of
copies as (
  select c.*, i.id as item_id, i.item_number, v.id as version_id,
    case when v.revision like '-%' then 'a draft' when rel.at < c.created_at then 'revision ' || v.revision else 'revision ' || v.revision || ', then a draft' end as version
  from clones c
  join items i on i.design_id = c.id and i.usage_of is not null and i.created_at < c.created_at + interval '15 minutes'
  join lateral (select o.id, o.revision from items o where o.design_id = c.source_id and (o.id = i.usage_of or (o.usage_of = i.usage_of and o.is_current))
                order by o.id = i.usage_of desc limit 1) v on true
  left join lateral (select min(co.created_at) as at from item_versions iv join commits co on co.id = iv.commit_id where iv.item_id = v.id and co.change_order_item_id is not null) rel on true),
found as (
  select c.code, c.source_code, c.created_at, c.item_number, c.version,
    case when t.design_id = c.source_id then 'line leads back into the source design' else 'line the source did not have' end as what,
    r.relationship_type || ' ' || t.item_number || coalesce(', quantity ' || trim_scale(r.quantity), '') || coalesce(', at ' || r.reference_designator, '') as detail
  from copies c
  join item_relationships r on r.source_id = c.item_id and r.relationship_type <> 'DerivedFrom' and r.created_by = c.created_by and r.created_at < c.created_at + interval '15 minutes'
  join items t on t.id = r.target_id
  left join items def on def.id = t.usage_of
  where t.design_id = c.source_id or not exists (
    select 1 from item_relationships o join items ot on ot.id = o.target_id
    where o.source_id = c.version_id and o.relationship_type = r.relationship_type
      and (o.target_id = r.target_id or ot.master_id = def.master_id or ot.usage_of = t.usage_of)
      and o.quantity is not distinct from r.quantity and o.find_number is not distinct from r.find_number
      and o.reference_designator is not distinct from r.reference_designator and o.target_make_code is not distinct from r.target_make_code and o.option is not distinct from r.option)
  union all
  select c.code, c.source_code, c.created_at, c.item_number, c.version, 'one file in several versions', f.original_file_name || ', ' || count(*) || ' times'
  from copies c join vault_files f on f.item_id = c.item_id and f.is_latest_version and f.deleted_at is null and f.uploaded_at < c.created_at + interval '15 minutes'
  group by 1, 2, 3, 4, 5, c.version_id, f.original_file_name
  having count(*) > 1 and exists (select 1 from vault_files old where old.item_id = c.version_id and not old.is_latest_version and old.original_file_name = f.original_file_name and old.file_hash = any (array_agg(f.file_hash)))
  union all
  select c.code, c.source_code, c.created_at, c.item_number, c.version, 'requirement without its parent', 'the parent was ' || p.item_number
  from copies c join requirements q on q.item_id = c.item_id and q.parent_requirement_id is null
  join requirements o on o.item_id = c.version_id join items p on p.id = o.parent_requirement_id and not coalesce(p.is_deleted, false))
select code as "cloned design", source_code as "made from", to_char(created_at, 'YYYY-MM-DD HH24:MI') as "cloned on", item_number as item, what, detail, version as "compared with"
from found order by created_at, code, item, what, detail;
\set n14 :ROW_COUNT

\echo
\echo '---------------------------------------------------------------------------------------'
\echo '15. Drafts with a second version on main (found while fixing problem 8)'
\echo '---------------------------------------------------------------------------------------'
\echo 'What a row means:   a program saved a draft directly on main, by naming the main branch. The web'
\echo '                    pages never do that. The old version then kept two versions of the draft: the'
\echo '                    parts list and the assemblies show the older one, and a change order that'
\echo '                    releases the draft without changing it releases the older one.'
\echo 'What to do:         before it is released: open the item on the change order that is to release it,'
\echo '                    change something in it there, and check it. The copy on the change order starts'
\echo '                    from the newer version. If the change order cannot open it, because the item'
\echo '                    was moved to another design and back, create the item again.'
\echo 'When it is nothing: both versions say the same.'
select v.item_number as item, v.item_type as type, v.name as "name in the newer one", dv.code as "newer one in", df.code as "older one in",
  to_char(v.modified_at, 'YYYY-MM-DD HH24:MI') as "last saved on", u.email as "last saved by"
from items v
join commits c on c.id = v.commit_id
join branches b on b.id = c.branch_id and b.branch_type = 'main'
join items f on f.master_id = v.master_id and f.id <> v.id and f.is_current and f.revision = '-' and not coalesce(f.is_deleted, false)
left join designs dv on dv.id = v.design_id
left join designs df on df.id = f.design_id
left join users u on u.id = v.modified_by
where v.revision like '-_%' and not coalesce(v.is_current, false) and not coalesce(v.is_deleted, false)
order by dv.code, v.item_number, v.modified_at;
\set n15 :ROW_COUNT

commit;

\echo
\echo '======================================================================================='
\echo 'Summary: rows found'
\echo '======================================================================================='
\echo 'Act on these first, before anything more is released:'
\echo '   1a  items of another design on a change order .................' :n1a
\echo '   6   half saved copies on a change order .......................' :n6
\echo '   9   change orders that are stuck ..............................' :n9
\echo '   10  drafts changed on a change order and outside it ...........' :n10
\echo '   11  change orders with work in a design not on their list .....' :n11
\echo 'Then look at what has already happened:'
\echo '   1b  items of another design already released ..................' :n1b
\echo '   2   items listed by somebody from outside their program .......' :n2
\echo '   3   designs that belong to no program .........................' :n3
\echo '   4   lines added to a revision after its release ...............' :n4
\echo '   5   lines a release changed although nobody had ...............' :n5
\echo '   7   released assemblies with a line to an unreleased item .....' :n7
\echo '   8   parts copied into a released design without a change order ' :n8
\echo '   14  cloned designs that differ from what was cloned ...........' :n14
\echo '   15  drafts with a second version on main ......................' :n15
\echo 'Only worth a question:'
\echo '   12  designs worked on by people from outside their program ....' :n12
\echo '   13  designs last changed by somebody from outside .............' :n13
