"""Exercise the real SQL with independent connections in an isolated CI database."""
import os
import subprocess
import time

def query(sql):
    return subprocess.check_output(['psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-c', sql], text=True).strip()

claim = "select count(*) from public.instagram_claim_media_cache(12,{org})"
a = "md5('org-a')::uuid"
b = "md5('org-b')::uuid"
assert query(claim.format(org=a)) == '2'
assert query(claim.format(org=b)) == '0', 'capacity must include other organizations'
assert query("select count(*) from instagram_media_cache where status='processing'") == '2'
query("update instagram_media_cache set status='ready' where id=(select id from instagram_media_cache where status='processing' limit 1)")
assert query(claim.format(org=b)) == '1'
query("update instagram_media_cache set locked_at=now()-interval '3 minutes' where status='processing'")
assert query(claim.format(org='null')) == '2', 'abandoned slots must be recoverable'
assert query("select has_function_privilege('authenticated','public.instagram_claim_media_cache(integer,uuid)','execute')") == 'f'
assert query("select has_function_privilege('anon','public.instagram_claim_media_cache(integer,uuid)','execute')") == 'f'
assert query("select has_function_privilege('service_role','public.instagram_claim_media_cache(integer,uuid)','execute')") == 't'
query("update instagram_media_cache set status='pending',attempts=0,locked_at=null")
holder = subprocess.Popen(['psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-c',
    "begin;" + claim.format(org=a) + ";select pg_sleep(3);commit;"],
    env={**os.environ, 'PGAPPNAME': 'instagram-capacity-holder'}, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
try:
    for _ in range(50):
        if query("select exists(select 1 from pg_locks l join pg_stat_activity a using(pid) where a.application_name='instagram-capacity-holder' and l.locktype='advisory' and l.granted)") == 't':
            break
        time.sleep(.05)
    else:
        raise AssertionError('holder did not acquire its capacity lock')
    assert query(claim.format(org=b)) == '0', 'a concurrent claimant must not oversubscribe'
    out, err = holder.communicate(timeout=10)
    assert holder.returncode == 0, err
    assert query(claim.format(org=b)) == '0', 'committed jobs must still occupy slots'
    assert query("select count(*) from instagram_media_cache where status='processing'") == '2'
finally:
    if holder.poll() is None:
        holder.kill()
        holder.wait()
print('Shared capacity, tenant selection, stale leases and concurrent claim checks passed.')
