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
