/** Public usernames are distinct from the private, page-scoped messaging ID. */
export function normalizeInstagramUsername(value: unknown): string {
  let username=String(value??'').trim();
  if(/^https?:\/\//i.test(username)) {
    try {
      const url=new URL(username);
      if(!['instagram.com','www.instagram.com'].includes(url.hostname.toLowerCase()))return '';
      username=url.pathname.split('/').filter(Boolean)[0]||'';
      if(['p','reel','reels','stories','direct','accounts'].includes(username.toLowerCase()))return '';
    } catch {return '';}
  }
  username=username.replace(/^@+/,'').replace(/\/$/,'');
  return /^[a-z0-9._]{1,30}$/i.test(username)?username.toLowerCase():'';
}

export function instagramProfileUrl(value:unknown):string {
  const username=normalizeInstagramUsername(value);
  return username?`https://www.instagram.com/${encodeURIComponent(username)}/`:'';
}

export const INSTAGRAM_TEMPLATE_VARIABLES=[
  {key:'instagram_contact_name',label:'نام مخاطب اینستاگرام',token:'{{instagram_contact_name}}'},
  {key:'instagram_contact_username',label:'نام کاربری مخاطب اینستاگرام',token:'{{instagram_contact_username}}'},
  {key:'instagram_contact_handle',label:'آیدی مخاطب با @',token:'{{instagram_contact_handle}}'},
] as const;

export function instagramTemplateContext(record:Record<string,any>={}):Record<string,string> {
  const contact=record.contacts||record.contact||record.instagram_contact||{};
  const username=normalizeInstagramUsername(record.instagram_contact_username||contact.username||record.author_username);
  const name=String(record.instagram_contact_name||contact.display_name||contact.name||record.author_name||'').trim();
  return {instagram_contact_name:name,instagram_contact_username:username,instagram_contact_handle:username?`@${username}`:''};
}

export function instagramFollowStatus(value:Record<string,any>|null|undefined):'following'|'not_following'|'unknown' {
  const raw=value?.is_user_follow_business??value?.is_following??value?.following??value?.follow_status??value?.status;
  if(raw===true||['true','following'].includes(String(raw).toLowerCase()))return 'following';
  if(raw===false||['false','not_following'].includes(String(raw).toLowerCase()))return 'not_following';
  return 'unknown';
}
