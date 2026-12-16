// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { downloadInstagramMedia, isInstagramMediaSource } from '../supabase/functions/instagram-boxapi/mediaCache';
import { extractMessageMedia } from '../supabase/functions/instagram-boxapi/messageMedia';
import { isDirectExternalInstagramMediaUrl, resolveInstagramCachedDisplayUrl } from '../utils/instagramMediaPresentation';

describe('Instagram media storage boundaries',()=>{
  it('rejects private hosts and validates redirected destinations before following them',async()=>{
    expect(isInstagramMediaSource('https://127.0.0.1/image.jpg')).toBe(false);
    expect(isInstagramMediaSource('https://fbcdn.net.evil.test/image.jpg')).toBe(false);
    const fetchMedia=vi.fn(async()=>new Response(null,{status:302,headers:{location:'http://169.254.169.254/latest/meta-data/'}}));
    await expect(downloadInstagramMedia('https://scontent.cdninstagram.com/image.jpg',{limit:1024,fetchMedia:fetchMedia as typeof fetch})).rejects.toThrow('source_host_not_allowed');
    expect(fetchMedia).toHaveBeenCalledTimes(1);
  });
  it('bounds streamed data even when Content-Length is absent',async()=>{
    const fetchMedia=vi.fn(async()=>new Response(new Uint8Array(2048),{headers:{'content-type':'image/jpeg'}}));
    await expect(downloadInstagramMedia('https://scontent.cdninstagram.com/image.jpg',{limit:1024,fetchMedia:fetchMedia as typeof fetch})).rejects.toThrow('source_too_large');
  });
  it('accepts audio without treating HTML error responses as media',async()=>{
    const fetchMedia=vi.fn(async()=>new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'audio/wav'}}));
    expect(await downloadInstagramMedia('https://lookaside.fbsbx.com/asset',{limit:1024,fetchMedia:fetchMedia as typeof fetch})).toMatchObject({mime:'audio/wav',extension:'wav'});
    await expect(downloadInstagramMedia('https://lookaside.fbsbx.com/asset',{limit:1024,fetchMedia:(async()=>new Response('<html>',{headers:{'content-type':'text/html'}})) as typeof fetch})).rejects.toThrow('source_type_not_supported');
  });
  it('keeps mentions distinct from replies and never attributes another persons story to the business',()=>{
    const mention=extractMessageMedia({}, {attachments:[{type:'story_mention',payload:{url:'https://lookaside.fbsbx.com/asset',story_id:'other-story'}}]},'business');
    expect(mention.storyInteractionType).toBe('story_mention');
    expect(mention.sharedPermalink).toBe('');
    expect(extractMessageMedia({}, {reply_to:{story:{id:'own-story',url:'https://lookaside.fbsbx.com/asset'}}},'business')).toMatchObject({storyInteractionType:'story_reply',sharedPermalink:'https://www.instagram.com/stories/business/'});
  });
  it('never renders uncached Meta CDN URLs directly in the browser while preserving local/S3 cached URLs',()=>{
    expect(isDirectExternalInstagramMediaUrl('https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1')).toBe(true);
    expect(isDirectExternalInstagramMediaUrl('https://scontent-dus1-1.cdninstagram.com/avatar.jpg')).toBe(true);
    expect(isDirectExternalInstagramMediaUrl('https://api.tazesystem.ir/storage/v1/object/public/images/a.jpg')).toBe(false);
    expect(resolveInstagramCachedDisplayUrl({url:''},'https://scontent-dus1-1.cdninstagram.com/avatar.jpg')).toBe('');
    expect(resolveInstagramCachedDisplayUrl({url:'https://api.tazesystem.ir/storage/v1/object/public/images/a.jpg',status:'ready'},'https://scontent.cdninstagram.com/a.jpg')).toBe('https://api.tazesystem.ir/storage/v1/object/public/images/a.jpg');
    expect(resolveInstagramCachedDisplayUrl({url:''},'/instagram-test/profile.svg')).toBe('/instagram-test/profile.svg');
  });
});
