import hashlib, json, os, re, subprocess, sys, urllib.request, urllib.error
from pathlib import Path
path, expected = sys.argv[1:3]
file = Path(path)
match = re.fullmatch(r'tazesystem-android-(\d+\.\d+\.\d+)\.apk',file.name)
if not match or not re.fullmatch('[0-9a-f]{64}',expected): raise SystemExit('Bad artifact')
version = match.group(1)
data = file.read_bytes()
if hashlib.sha256(data).hexdigest()!=expected or not data.startswith(b'PK'): raise SystemExit('Invalid APK')
obj = 'images/mobile-releases/'+file.name
url = 'https://api.tazesystem.ir/storage/v1/object/public/'+obj
mime = 'application/vnd.android.package-archive'
def check_public():
    try:
        with urllib.request.urlopen(url, timeout=90) as resp:
            if resp.status!=200 or resp.headers.get_content_type()!=mime or hashlib.sha256(resp.read()).hexdigest()!=expected:
                raise SystemExit('Public APK failed verification')
            print('Verified public APK',resp.status,mime,expected)
            return True
    except urllib.error.HTTPError as exc:
        if exc.code not in [400,404]: raise
        return False
if not check_public():
    c = json.loads(subprocess.check_output(['docker','inspect','supabase-storage']))[0]
    key = next(x.split('=',1)[1] for x in c['Config']['Env'] if x.startswith('SERVICE_KEY='))
    ip = next(iter(c['NetworkSettings']['Networks'].values()))['IPAddress']
    req = urllib.request.Request('http://'+ip+':5000/object/'+obj,data=data,headers={'Authorization':'Bearer '+key,'apikey':key,'Content-Type':mime,'x-upsert':'false'})
    with urllib.request.urlopen(req, timeout=90) as resp:
        print('Uploaded APK',resp.status)
    if not check_public(): raise SystemExit('Public APK unavailable')
sql = f"""
begin;
set local lock_timeout='5s';
lock table public.saas_mobile_app_releases in share row exclusive mode;
do $$ declare old_release public.saas_mobile_app_releases%rowtype; m record; r jsonb;
begin
 select * into strict old_release from public.saas_mobile_app_releases where platform='android' and is_active for update;
 if old_release.version !~ '^[0-9]+[.][0-9]+[.][0-9]+$' or string_to_array(old_release.version,'.')::int[] > string_to_array('{version}','.')::int[] then raise exception 'Release changed'; end if;
 if old_release.version <> '{version}' then
   update public.saas_mobile_app_releases set is_active=false,updated_at=now() where id=old_release.id;
   insert into public.saas_mobile_app_releases(platform,version,min_required_version,download_url,release_notes,is_active)
   values ('android','{version}',old_release.min_required_version,'{url}','بهبود تماس اینترنتی و پخش صدای ضبط‌شده، باز کردن شماره‌گیر گوشی یا برنامه از اعلان تماس ازدست‌رفته، انتخاب نماد و رنگ گروه و اشاره به اعضا و نقش‌ها با @.',true);
 end if;
 select u.org_id,u.user_id into strict m from user_organization_memberships u join organizations o on o.id=u.org_id where o.slug='kalamapp' and u.is_active and o.is_active and public.org_has_plan_feature(o.id,'mobile_android_app',false) limit 1;
 perform set_config('request.jwt.claim.sub',m.user_id::text,true);
 perform set_config('request.headers',jsonb_build_object('x-organization-id',m.org_id)::text,true);
 r:=public.get_current_mobile_app_release('android');
 if (r->>'allowed') is distinct from 'true' or (r#>>'{{release,version}}') is distinct from '{version}' or (r#>>'{{release,download_url}}') is distinct from '{url}' or (r#>>'{{release,min_required_version}}') is distinct from old_release.min_required_version then raise exception 'Release verification failed'; end if;
end $$;
commit;
begin;
do $$ declare m record; begin
select u.org_id,u.user_id into strict m from user_organization_memberships u join organizations o on o.id=u.org_id where o.slug='kalamapp' and u.is_active and o.is_active and public.org_has_plan_feature(o.id,'mobile_android_app',false) limit 1;
perform set_config('request.jwt.claim.sub',m.user_id::text,true);
perform set_config('request.headers', jsonb_build_object('x-organization-id',m.org_id)::text,true);
end $$;
set local role authenticated;
select r->>'allowed',r#>>'{release,version}',r#>>'{release,download_url}' from (select public.get_current_mobile_app_release('android') r) a;
rollback;
"""
subprocess.run(['docker','exec','-i','supabase-db','psql','-X','-v','ON_ERROR_STOP=1','-At','-U','supabase_admin','-d','postgres'],input=sql.encode(),check=True)
