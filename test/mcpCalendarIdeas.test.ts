// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { executeMcpTool, type McpAuthContext, type McpStorageAdapter } from '../supabase/functions/_shared/mcp-runtime';

const sql = (file: string) => readFileSync(file, 'utf8').replaceAll('\r', '');
const source = sql('database_v1_bootstrap_clean.sql');
function table(name: string) {
  const start = source.indexOf('CREATE TABLE public.' + name + ' (');
  if (start < 0) throw new Error(name);
  return source.slice(start, source.indexOf('\n);', start) + 3);
}

// Run the actual phase 688 writer and 701 wrapper against an isolated database.
// Membership, plan and permission services are stubs. MCP still checks the role.
it('commits a reviewed idea batch exactly once and rolls back partial stage failures', async () => {
  const db = new PGlite();
  const [org, actor, calendar, first, second] = Array.from({ length: 5 }, () => crypto.randomUUID());
  const ideaTable = sql('database_v1_phase690_content_calendar_ideas.sql')
    .split('create table if not exists public.content_calendar_ideas')[1].split('\n);')[0];
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
      create function current_org_id() returns uuid language sql as $$select '${org}'::uuid$$;
      create function current_user_has_role_permission_entry(text,text,text,boolean) returns boolean language sql as $$select true$$;
      create function org_has_plan_feature(uuid,text,boolean) returns boolean language sql as $$select true$$;
      create function org_has_plan_module(uuid,text,boolean) returns boolean language sql as $$select true$$;
      create function generate_short_share_token(integer) returns text language sql as $$select 'test'$$;
      create table organizations(id uuid primary key,is_active boolean);
      create table profiles(id uuid primary key);
      create table org_roles(id uuid primary key,org_id uuid);
      create table user_organization_memberships(user_id uuid,org_id uuid,is_active boolean,is_owner boolean,role_id uuid);
      insert into organizations values('${org}',true);
      insert into profiles values('${actor}');
      insert into user_organization_memberships values('${actor}','${org}',true,false,null);
      ${['content_calendars','tasks','process_templates','process_template_stages','process_runs','process_run_stages'].map(table).join('\n')}
      alter table tasks add primary key(id);
      alter table content_calendars add primary key(id);
      create table content_calendar_ideas${ideaTable}
      );
      insert into content_calendars(id,name) values('${calendar}','تقویم نمونه');
      insert into content_calendar_ideas(id,content_calendar_id,name,content_type,status,target_date,priority,description)
        values('${first}','${calendar}','ایده یک','video','approved','2027-01-05','high','متن یک'),
              ('${second}','${calendar}','ایده دو','post','approved','2027-01-06','medium','متن دو');
      grant usage on schema auth to service_role;
      grant all on all tables in schema public to service_role;
    `);
    await db.exec(sql('database_v1_phase688_calendar_activities_and_cost_pricing.sql').split('-- A stale approval')[0]+'commit;');
    const migration = sql('database_v1_phase701_mcp_calendar_ideas.sql');
    await db.exec(migration);
    await db.exec(migration);
    await db.exec('set role service_role');
    const auth = {
      orgId:org, userId:actor, isOwner:true, permissions:{}, moduleSettings:{}, scopes:['mcp:read','mcp:write'],
      planContext:{available:true,features:{mcp_access:true,content_calendar:true},
        enabledModules:{content_calendars:true,content_calendar_ideas:true,tasks:true,process_runs:true}},
    } as unknown as McpAuthContext;
    const read = async (name:string) => (await db.query<{row:Record<string,any>}>(
      'select to_jsonb(t) as row from ' + name + ' t')).rows.map(item=>item.row);
    const call = async (params: Record<string,unknown>) => (await db.query<{result:any}>(
      'select mcp_commit_calendar_ideas($1,$2,$3,$4,$5,$6) as result',
      [params.p_org,params.p_actor,params.p_calendar,params.p_version,params.p_key,JSON.stringify(params.p_groups)],
    )).rows[0].result;
    let captured:Record<string,any> = {};
    const storage = {
      select: async (name:string) => ['content_calendars','content_calendar_ideas'].includes(name) ? read(name) : [],
      commitCalendarIdeas: async (params:Record<string,any>) => { captured=params; return call(params); },
    } as unknown as McpStorageAdapter;
    const args = { calendar_id:calendar,items:[{idea_id:first,preset_key:'video_production'},{idea_id:second}] };
    const preview = await executeMcpTool(auth,storage,'preview_calendar_ideas',args);
    expect(preview.totalTasks).toBe(4);
    const commit = () => executeMcpTool(auth,storage,'commit_calendar_ideas',{...args,confirmation:preview.confirmation});
    await db.exec("reset role; alter table tasks add constraint reject_last check(name <> 'ایده دو'); set role service_role");
    await expect(commit()).rejects.toMatchObject({code:'23514'});
    expect(await read('tasks')).toHaveLength(0);
    expect(await read('process_runs')).toHaveLength(0);
    await db.exec('reset role; alter table tasks drop constraint reject_last; set role service_role');
    const result=await commit();
    expect(result.scheduled).toBe(2);
    expect(result.links.map((link:any)=>link.task_id)).toEqual([result.created_tasks[0].id,result.created_tasks[3].id]);
    const tasks=await read('tasks');
    expect(tasks.find(row=>row.id===result.links[0].task_id)).toMatchObject({priority:'high',description:'متن یک'});
    expect((await read('content_calendar_ideas')).every(row=>row.status==='scheduled' && row.related_task_id)).toBe(true);
    await expect(call(captured)).rejects.toMatchObject({code:'40001'});
    expect(await read('tasks')).toHaveLength(4);
  } finally {
    await db.close();
  }
}, 30000);
