// @vitest-environment node
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
it('supports bounded workflow lookup and stable message paging without a whole-table scan',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create table workflow_logs(org_id uuid,module_id text,record_id uuid,created_at timestamptz);
   create table instagram_messages(org_id uuid,conversation_id uuid,created_at timestamptz,id uuid);`);
  const migration=readFileSync('database_v1_phase639_instagram_inbox_loading_indexes.sql','utf8').replace(/\bconcurrently\b/gi,'');
  await db.exec(migration);await db.exec(migration);
  await db.exec('set enable_seqscan=off');
  const plan=await db.query<any>(`explain select * from workflow_logs where org_id='71000000-0000-4000-8000-000000000001' and module_id='instagram_interaction_events' and record_id='72000000-0000-4000-8000-000000000001' order by created_at desc limit 1`);
  expect(JSON.stringify(plan.rows)).toContain('idx_workflow_logs_org_module_record_created');
  const messages=await db.query<any>(`explain select * from instagram_messages where org_id='71000000-0000-4000-8000-000000000001' and conversation_id='72000000-0000-4000-8000-000000000001' order by created_at desc,id desc limit 51`);
  expect(JSON.stringify(messages.rows)).toContain('idx_instagram_messages_org_conversation_cursor');
 }finally{await db.close();}
});
