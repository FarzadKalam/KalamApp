// @vitest-environment node
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
it('supports bounded workflow lookup and stable message paging without a whole-table scan',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create table workflow_logs(org_id uuid,module_id text,record_id uuid,created_at timestamptz);
   create table instagram_messages(org_id uuid,conversation_id uuid,created_at timestamptz,id uuid);
   create table instagram_social_media(org_id uuid,provider_media_id text,permalink text);`);
  const migration=readFileSync('database_v1_phase639_instagram_inbox_loading_indexes.sql','utf8').replace(/\bconcurrently\b/gi,'');
  await db.exec(migration);await db.exec(migration);
  const mediaIndexes=readFileSync('database_v1_phase643_instagram_shared_media_lookup_indexes.sql','utf8').replace(/\bconcurrently\b/gi,'');
  await db.exec(mediaIndexes);await db.exec(mediaIndexes);
  await db.exec('set enable_seqscan=off');
  const plan=await db.query<any>(`explain select * from workflow_logs where org_id='71000000-0000-4000-8000-000000000001' and module_id='instagram_interaction_events' and record_id='72000000-0000-4000-8000-000000000001' order by created_at desc limit 1`);
  expect(JSON.stringify(plan.rows)).toContain('idx_workflow_logs_org_module_record_created');
  const messages=await db.query<any>(`explain select * from instagram_messages where org_id='71000000-0000-4000-8000-000000000001' and conversation_id='72000000-0000-4000-8000-000000000001' order by created_at desc,id desc limit 51`);
  expect(JSON.stringify(messages.rows)).toContain('idx_instagram_messages_org_conversation_cursor');
  const stories=await db.query<any>(`explain select provider_media_id from instagram_social_media where org_id='71000000-0000-4000-8000-000000000001' and provider_media_id in ('story-one','story-two')`);
  expect(JSON.stringify(stories.rows)).toContain('idx_instagram_social_media_org_provider_media');
  const links=await db.query<any>(`explain select permalink from instagram_social_media where org_id='71000000-0000-4000-8000-000000000001' and permalink in ('https://www.instagram.com/p/example/')`);
  expect(JSON.stringify(links.rows)).toContain('idx_instagram_social_media_org_permalink');
 }finally{await db.close();}
});
