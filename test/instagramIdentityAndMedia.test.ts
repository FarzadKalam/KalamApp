// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {normalizeInstagramUsername,instagramProfileUrl,instagramTemplateContext,instagramFollowStatus} from '../shared/instagramIdentity';
import {extractMessageMedia} from '../supabase/functions/instagram-boxapi/messageMedia';
import {instagramMediaOperations,validateInstagramAttachment} from '../supabase/functions/_shared/instagram-media';
import {releaseInstagramFollowReplies} from '../supabase/functions/instagram-boxapi/followGate';
describe('Instagram public identity and media',()=>{
  it('accepts usernames and profile links without treating arbitrary links as identities',()=>{
    expect(normalizeInstagramUsername('@Golbahar.Kalametaze')).toBe('golbahar.kalametaze');
    expect(instagramProfileUrl('https://www.instagram.com/example.name/')).toBe('https://www.instagram.com/example.name/');
    for(const value of ['https://evil.test/user','https://instagram.com/stories/page/1','bad/name','71000000-0000-4000-8000-000000000001'])expect(normalizeInstagramUsername(value)).toBe('');
  });
  it('uses real names only and never substitutes the scoped ID',()=>{
    expect(instagramTemplateContext({contacts:{instagram_scoped_id:'123456789'}})).toEqual({instagram_contact_name:'',instagram_contact_username:'',instagram_contact_handle:''});
    expect(instagramTemplateContext({contacts:{display_name:'نام واقعی',username:'example'}})).toMatchObject({instagram_contact_name:'نام واقعی',instagram_contact_handle:'@example'});
    expect(instagramFollowStatus({is_user_follow_business:false})).toBe('not_following');
    expect(instagramFollowStatus({})).toBe('unknown');
  });
  it('recognizes the real nested story reply and keeps the CDN URL distinct from the story identity',()=>{
    const media=extractMessageMedia({}, {text:'reply',reply_to:{story:{id:'123',url:'https://lookaside.fbsbx.com/ig_messaging_cdn/?asset=abc'}}},'page');
    expect(media).toMatchObject({storyId:'123',sharedMediaType:'story',sharedPermalink:'https://www.instagram.com/stories/page/',attachmentThumbnailUrl:'https://lookaside.fbsbx.com/ig_messaging_cdn/?asset=abc'});
  });
  it('preserves attachment order, batches only adjacent images, and rejects unsupported documents and oversized media',()=>{
    const file=(name:string,mimeType:string)=>({name,mimeType,url:'https://files.example.test/'+name});
    const operations=instagramMediaOperations([file('one.jpg','image/jpeg'),file('two.png','image/png'),file('voice.wav','audio/wav'),file('last.jpg','image/jpeg')]);
    expect(operations.map(item=>item.operation)).toEqual(['send_image','send_attachment','send_image']);
    expect(operations[0].body.images).toHaveLength(2);
    expect(operations[1].body.attachment_type).toBe('audio');
    expect(()=>validateInstagramAttachment(file('document.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).toThrow('فرمت');
    expect(()=>validateInstagramAttachment({...file('big.jpg','image/jpeg'),sizeBytes:8*1024*1024+1})).toThrow('۸');
    expect(()=>validateInstagramAttachment({...file('big.pdf','application/pdf'),sizeBytes:25*1024*1024+1})).toThrow('۲۵');
  });
  it('never releases a follow continuation without both a current DM window and a confirmed follow result',async()=>{
    const mutations:any[]=[];
    let inbound=new Date().toISOString();
    const read=async(path:string,options?:any)=>{
      if(options?.method==='PATCH'){mutations.push(JSON.parse(options.body));return [];}
      if(path.startsWith('instagram_contacts?'))return [{id:'contact'}];
      if(path.startsWith('instagram_conversations?'))return [{last_eligible_inbound_at:inbound}];
      return [{id:'pending',payload:{__follow_gate:{required:true,expires_at:new Date(Date.now()+3600000).toISOString()}}}];
    };
    const options={read,provider:{org_id:'org'},account:{id:'page'},scopedId:'person'};
    expect(await releaseInstagramFollowReplies({...options,following:false})).toBe(0);
    expect(mutations).toHaveLength(0);
    expect(await releaseInstagramFollowReplies({...options,following:true})).toBe(1);
    expect(mutations[0].status).toBe('queued');
    inbound=new Date(Date.now()-86400001).toISOString();
    expect(await releaseInstagramFollowReplies({...options,following:true})).toBe(0);
    expect(mutations).toHaveLength(1);
  });
});


describe('Instagram account profile synchronization endpoint',()=>{
  it('accepts the inbox request without a provider selection and stays scoped to its organization',async()=>{
    let handler:((request:Request)=>Promise<Response>)|undefined;
    const organization='71000000-0000-4000-8000-000000000001';
    const requests:string[]=[];
    vi.stubGlobal('Deno',{
      env:{get:(key:string)=>(({SUPABASE_URL:'https://db.example.test',SUPABASE_SERVICE_ROLE_KEY:'test-service-key'} as Record<string,string>)[key])},
      serve:(callback:any)=>{handler=callback;},
    });
    vi.stubGlobal('fetch',vi.fn(async(input:any)=>{
      const url=String(input);requests.push(url);
      if(url.startsWith('https://db.example.test/rest/v1/instagram_accounts?'))return Response.json([]);
      throw new Error('Unexpected request: '+url);
    }));
    try {
      await import('../supabase/functions/instagram-boxapi/index');
      expect(handler).toBeTypeOf('function');
      const response=await handler!(new Request('https://api.example.test/functions/v1/instagram-boxapi',{
        method:'POST',headers:{Authorization:'Bearer test-service-key','Content-Type':'application/json'},
        body:JSON.stringify({action:'sync_account_profiles',orgId:organization}),
      }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({success:true,queuedCount:0});
      expect(requests).toHaveLength(1);
      expect(new URL(requests[0]).searchParams.get('org_id')).toBe('eq.'+organization);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
