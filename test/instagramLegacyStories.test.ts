// @vitest-environment node
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {it,expect} from 'vitest';

it('repairs legacy story identity without replaying workflows or Studio, and restores the triggers',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create table instagram_messages(id int,org_id int,provider_payload jsonb,shared_media_type text,story_interaction_type text,shared_permalink text);
   create table instagram_interaction_events(id int,org_id int,payload jsonb,media_type text,story_interaction_type text,media_permalink text);
   create table effects(kind text);
   create function record_effect() returns trigger language plpgsql as $$begin insert into effects values(tg_table_name);return new;end$$;
   create trigger instagram_message_bridge_projection after update on instagram_messages for each row execute function record_effect();
   create trigger workflow_event_queue_row after update on instagram_interaction_events for each row execute function record_effect();`);
  const fixtures=[
   {message:{attachments:[{type:'story_mention',payload:{url:'https://lookaside.fbsbx.com/asset'}}]}},
   {message:{reply_to:{story:{id:'own'}}}},
   {attachments:[{type:'story_share'}]},
   {attachment:{type:'story_mention',payload:{permalink:'https://www.instagram.com/stories/real.author/123/'}}},
  ];
  for(let i=0;i<fixtures.length;i++)for(const [table,payload,media,link] of [
   ['instagram_messages','provider_payload','shared_media_type','shared_permalink'],
   ['instagram_interaction_events','payload','media_type','media_permalink'],
  ])await db.query(`insert into ${table}(id,org_id,${payload},${media},${link}) values($1,$2,$3::jsonb,'story','https://www.instagram.com/stories/business/false/')`,[i+1,i%2+1,JSON.stringify(fixtures[i])]);
  const migration=readFileSync('database_v1_phase638_instagram_legacy_story_classification.sql','utf8');
  await db.exec(migration);await db.exec(migration);
  const rows=(await db.query<any>('select story_interaction_type,shared_permalink from instagram_messages order by id')).rows;
  expect(rows.map(row=>row.story_interaction_type)).toEqual(['story_mention','story_reply','story_share','story_mention']);
  expect(rows[0].shared_permalink).toBeNull();
  expect(rows[1].shared_permalink).toBe('https://www.instagram.com/stories/business/false/');
  expect(rows[3].shared_permalink).toBe('https://www.instagram.com/stories/real.author/123/');
  expect((await db.query<any>('select count(*)::int n from effects')).rows[0].n).toBe(0);
  expect((await db.query<any>('select story_interaction_type from instagram_interaction_events order by id')).rows.map(row=>row.story_interaction_type)).toEqual(rows.map(row=>row.story_interaction_type));
  await db.exec("update instagram_messages set shared_permalink=null where id=2;update instagram_interaction_events set media_permalink=null where id=2;");
  expect((await db.query<any>('select count(*)::int n from effects')).rows[0].n).toBe(2);
 }finally{await db.close();}
});
