-- Repair presentation metadata only; never replay a workflow or Studio event.
begin;

alter table public.instagram_messages disable trigger instagram_message_bridge_projection;
alter table public.instagram_interaction_events disable trigger workflow_event_queue_row;

create temporary table instagram_legacy_story_classification on commit drop as
with legacy as (
 select 'message'::text record_kind,id,org_id,provider_payload raw
 from public.instagram_messages where shared_media_type='story' and story_interaction_type is null
 union all
 select 'interaction',id,org_id,payload
 from public.instagram_interaction_events where media_type='story' and story_interaction_type is null
), normalized as (
 select *,coalesce(raw#>'{message,attachments,0}',raw#>'{attachments,0}',
  raw#>'{message,attachment}',raw->'attachment',raw#>'{message,attachments}',raw->'attachments','{}'::jsonb) attachment
 from legacy
), classified as (
 select *,case
  when lower(coalesce(attachment->>'type',attachment#>>'{payload,type}','')) in ('story_mention','story-mention') then 'story_mention'
  when jsonb_typeof(coalesce(raw#>'{message,reply_to,story}',raw#>'{reply_to,story}',attachment#>'{payload,reply_to,story}'))='object' then 'story_reply'
  else 'story_share' end story_kind,
 coalesce(attachment#>>'{payload,permalink}',attachment#>>'{payload,url}',attachment->>'url',raw#>>'{message,permalink}',raw->>'permalink') explicit_link
 from normalized
)
select record_kind,id,org_id,story_kind,
 case when explicit_link ~* '^https?://(www\.)?instagram\.com/(stories|p|reel|reels)/' then explicit_link else null end safe_permalink
from classified;

update public.instagram_messages m set story_interaction_type=c.story_kind,
 shared_permalink=case when c.story_kind='story_mention' then c.safe_permalink else m.shared_permalink end
from instagram_legacy_story_classification c
where c.record_kind='message' and m.id=c.id and m.org_id=c.org_id and m.story_interaction_type is null;

update public.instagram_interaction_events e set story_interaction_type=c.story_kind,
 media_permalink=case when c.story_kind='story_mention' then c.safe_permalink else e.media_permalink end
from instagram_legacy_story_classification c
where c.record_kind='interaction' and e.id=c.id and e.org_id=c.org_id and e.story_interaction_type is null;

alter table public.instagram_messages enable trigger instagram_message_bridge_projection;
alter table public.instagram_interaction_events enable trigger workflow_event_queue_row;
commit;
