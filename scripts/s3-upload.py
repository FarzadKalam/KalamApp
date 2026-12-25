#!/usr/bin/env python3
"""Zero-dependency streaming S3-compatible uploader (AWS SigV4, ParsPack compatible).

Reads credentials from environment variables only (never prints secrets):
  - AWS_ACCESS_KEY_ID
  - AWS_SECRET_ACCESS_KEY
  - GLOBAL_S3_ENDPOINT (e.g. https://c123.parspack.net)
  - GLOBAL_S3_BUCKET
  - GLOBAL_S3_FORCE_PATH_STYLE (default: true)
  - REGION (default: us-east-1)
  - S3_OBJECT_ACL (default: private)

Usage:
  s3-upload.py <local_file_path> <object_key>
"""

import datetime
import hashlib
import hmac
import http.client
import os
import ssl
import sys
import urllib.parse


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _signing_key(secret: str, date_stamp: str, region: str, service: str) -> bytes:
    k_date = _sign(("AWS4" + secret).encode("utf-8"), date_stamp)
    k_region = _sign(k_date, region)
    k_service = _sign(k_region, service)
    return _sign(k_service, "aws4_request")


def upload(local_path: str, object_key: str) -> None:
    access_key = os.environ.get("AWS_ACCESS_KEY_ID", "").strip()
    secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY", "").strip()
    endpoint = os.environ.get("GLOBAL_S3_ENDPOINT", "").strip()
    bucket = os.environ.get("GLOBAL_S3_BUCKET", "").strip()
    region = os.environ.get("REGION", "").strip() or "us-east-1"
    force_path_style = os.environ.get("GLOBAL_S3_FORCE_PATH_STYLE", "true").strip().lower() not in ("0", "false", "no")
    acl = os.environ.get("S3_OBJECT_ACL", "private").strip() or "private"

    if not all([access_key, secret_key, endpoint, bucket]):
        raise RuntimeError("Missing required S3 env vars (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, GLOBAL_S3_ENDPOINT, GLOBAL_S3_BUCKET).")

    if "://" not in endpoint:
        proto = os.environ.get("GLOBAL_S3_PROTOCOL", "https").strip() or "https"
        endpoint = f"{proto}://{endpoint}"

    parsed = urllib.parse.urlparse(endpoint)
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        raise RuntimeError(f"Unsupported S3 endpoint scheme: {scheme}")

    base_host = parsed.netloc
    port = parsed.port
    hostname = parsed.hostname or ""
    clean_key = object_key.lstrip("/")
    quoted_key = "/".join(urllib.parse.quote(part, safe="-_.~") for part in clean_key.split("/"))

    if force_path_style:
        host_header = base_host
        target_host = hostname
        path_prefix = parsed.path.rstrip("/")
        canonical_uri = f"{path_prefix}/{urllib.parse.quote(bucket, safe='-_.~')}/{quoted_key}"
    else:
        host_header = f"{bucket}.{base_host}"
        target_host = f"{bucket}.{hostname}"
        path_prefix = parsed.path.rstrip("/")
        canonical_uri = f"{path_prefix}/{quoted_key}"

    content_length = os.path.getsize(local_path)
    now = datetime.datetime.now(datetime.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    payload_hash = "UNSIGNED-PAYLOAD"

    headers_to_sign = {
        "host": host_header,
        "x-amz-acl": acl,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    sorted_keys = sorted(headers_to_sign.keys())
    canonical_headers = "".join(f"{k}:{headers_to_sign[k]}\n" for k in sorted_keys)
    signed_headers = ";".join(sorted_keys)

    canonical_request = "\n".join([
        "PUT",
        canonical_uri,
        "",
        canonical_headers,
        signed_headers,
        payload_hash,
    ])
    credential_scope = f"{date_stamp}/{region}/s3/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        credential_scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ])
    signature = hmac.new(
        _signing_key(secret_key, date_stamp, region, "s3"),
        string_to_sign.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    authorization = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )

    if scheme == "https":
        conn = http.client.HTTPSConnection(target_host, port or 443, timeout=300, context=ssl.create_default_context())
    else:
        conn = http.client.HTTPConnection(target_host, port or 80, timeout=300)

    try:
        conn.putrequest("PUT", canonical_uri, skip_host=True, skip_accept_encoding=True)
        conn.putheader("Host", host_header)
        conn.putheader("Content-Length", str(content_length))
        conn.putheader("Content-Type", "application/octet-stream")
        conn.putheader("x-amz-acl", acl)
        conn.putheader("x-amz-content-sha256", payload_hash)
        conn.putheader("x-amz-date", amz_date)
        conn.putheader("Authorization", authorization)
        conn.endheaders()

        with open(local_path, "rb") as f:
            while True:
                chunk = f.read(1024 * 1024)
                if not chunk:
                    break
                conn.send(chunk)

        resp = conn.getresponse()
        body = resp.read(2048).decode("utf-8", errors="replace")
        if resp.status not in (200, 201, 204):
            raise RuntimeError(f"S3 PUT failed with HTTP {resp.status}: {body[:500]}")
    finally:
        conn.close()


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: s3-upload.py <local_file_path> <object_key>", file=sys.stderr)
        return 2
    upload(sys.argv[1], sys.argv[2])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
