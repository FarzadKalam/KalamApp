const text=(value:unknown)=>String(value??'').trim();
const permalink=(value:unknown)=>/^https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|reels|stories)\//i.test(text(value));
const timestamp=(value:unknown)=>{
  if(!text(value))return null;
  const n=Number(value),at=Number.isFinite(n)&&n>0?(n<10000000000?n*1000:n):Date.parse(text(value));
  return Number.isFinite(at)?new Date(at).toISOString():null;
};

/** Both the current message.reply_to.story payload and older wrappers are accepted. */
export function extractMessageMedia(entry:any,message:any,accountUsername='') {
  const candidates=[message?.attachments,entry?.attachments,message?.attachment,entry?.attachment];
  const attachment=(candidates.find(Array.isArray)||candidates.filter(value=>value&&typeof value==='object'))[0]||{};
  const payload=attachment.payload||attachment.data||{};
  const reply=message?.reply_to||entry?.reply_to||payload?.reply_to||{};
  const story=reply.story||entry?.story||message?.story||payload?.story||reply;
  const share=entry?.share||message?.share||payload?.share||{};
  const attachmentType=text(attachment.type||payload.type).toLowerCase();
  const isStoryMention=attachmentType==='story_mention'||attachmentType==='story-mention';
  const isStoryReply=Boolean(reply.story);
  const isStory=isStoryMention||isStoryReply||Boolean(entry?.story||message?.story||payload?.story)||/story/i.test(attachmentType);
  const storyInteractionType=isStoryMention?'story_mention':isStoryReply?'story_reply':isStory?'story_share':null;
  const reference=text(story?.permalink||story?.url||share?.permalink||share?.url||entry?.permalink||message?.permalink||payload?.permalink||payload?.url);
  const storyId=text(story?.id||story?.story_id||payload?.story_id);
  const sharedMediaId=text(share?.media_id||share?.id||payload?.media_id||payload?.reel_video_id||entry?.media_id||storyId);
  const storyOwner=isStoryReply?accountUsername:text(story?.owner?.username||story?.username);
  // Graph media IDs do not identify a public story URL. Only trust an actual permalink.
  const storyLink=isStory&&storyOwner?`https://www.instagram.com/stories/${encodeURIComponent(storyOwner)}/`:'';
  const sharedPermalink=permalink(reference)?reference:storyLink;
  const rawType=text(payload?.reel_video_id?'reel':story?.media_type||share?.media_type||payload?.media_type||attachment?.type||entry?.media_type||message?.media_type).toLowerCase();
  const sharedMediaType=isStory||/\/stories\//i.test(sharedPermalink)?'story':rawType.includes('reel')||/\/reels?\//i.test(sharedPermalink)?'reel':rawType==='ig_post'||rawType==='post'||permalink(sharedPermalink)?'post':null;
  const attachmentUrl=text(payload?.image_url||payload?.video_url||payload?.url||attachment?.url||message?.image?.url||message?.video?.url||entry?.image?.url||entry?.video?.url||(isStory?story.url:''));
  const attachmentThumbnailUrl=text(story?.thumbnail_url||story?.thumbnail||payload?.thumbnail_url||payload?.thumbnail||payload?.image?.url||attachment?.thumbnail_url||attachment?.thumbnail||message?.image?.url||entry?.image?.url||(isStory?story.url:''));
  const kind=text(attachment?.type||payload?.type||entry?.type||message?.type).toLowerCase();
  const messageType=sharedMediaType?'share':kind.includes('image')||message?.image?.url||entry?.image?.url?'image':kind.includes('video')||message?.video?.url||entry?.video?.url?'video':kind.includes('audio')?'audio':kind.includes('file')?'file':attachmentUrl?'other':'text';
  return {storyId,sharedMediaId,attachmentUrl:permalink(attachmentUrl)?'':attachmentUrl,attachmentThumbnailUrl:permalink(attachmentThumbnailUrl)?'':attachmentThumbnailUrl,
    sharedPermalink,sharedMediaType,storyInteractionType,messageType,title:text(share?.title||story?.title||payload?.title||attachment?.title||message?.title),
    caption:text(share?.caption||story?.caption||payload?.caption||attachment?.caption||message?.caption),
    expiresAt:timestamp(story?.expires_at||story?.expiration_time||story?.expires||payload?.expires_at||payload?.expiration_time)};
}
