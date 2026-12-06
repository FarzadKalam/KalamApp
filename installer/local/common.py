"""Small, dependency-free contracts shared by the packager, worker and offline installer."""
from __future__ import annotations
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tempfile
from urllib.parse import urlsplit


REVOKED_RELEASE_KEY = "c964e68125c81a6cebccd8a2d8a299d466b8ebb769312573ff660fb4a12d9e27"
REQUIRED_RELEASE_CHECKS = ("central_release", "clean_database", "offline_install", "outbound_isolation", "backup_restore")


class InstallError(Exception):
    def __init__(self, code: str, message: str, action: str = "Run doctor and review the installation guide."):
        super().__init__(message)
        self.code, self.message, self.action = code, message, action


def read_json(path: Path):
    with path.open(encoding="utf-8-sig") as stream:
        return json.load(stream)


def atomic_json(path: Path, data, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".write-")
    try:
        os.chmod(temporary, mode)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def inside(root: Path, relative: str) -> Path:
    name = PurePosixPath(relative)
    if not relative or "\\" in relative or name.is_absolute() or any(p in ("..", ".") for p in name.parts) or ":" in relative:
        raise InstallError("INVALID_PATH", "The package contains an invalid path.")
    target = root.joinpath(*name.parts)
    if target.is_symlink() or any(p.is_symlink() for p in target.parents if p != root.parent):
        raise InstallError("SYMLINK_NOT_ALLOWED", "Symbolic links are not allowed in release files.")
    if not target.resolve().is_relative_to(root.resolve()):
        raise InstallError("INVALID_PATH", "The package path escapes its root.")
    return target


def run(args, *, cwd=None, input=None, env=None, timeout=120):
    try:
        result = subprocess.run([str(a) for a in args], cwd=cwd, input=input, env=env,
                                capture_output=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired):
        raise InstallError("COMMAND_UNAVAILABLE", "A required command is unavailable or timed out.", "Check prerequisites and service status.") from None
    if result.returncode:
        # Child output can contain passwords, SQL data or connection strings. Never echo it.
        raise InstallError("COMMAND_FAILED", "A required operation failed.", "Run doctor; inspect the service locally without sharing credentials.")
    return result.stdout.decode("utf-8", errors="replace")


def origin(value: str) -> str:
    parsed = urlsplit(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/"):
        raise InstallError("INVALID_ORIGIN", "An HTTPS origin without a path is required.")
    if any(c not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-" for c in parsed.hostname):
        raise InstallError("INVALID_ORIGIN", "Use an ASCII DNS name or IPv4 address.")
    return f"https://{parsed.netloc}".rstrip("/")


def check_release_key(key: Path, *, public: bool):
    options = ["-pubin"] if public else []
    try:
        result = subprocess.run(
            ["openssl", "pkey", *options, "-in", str(key), "-pubout", "-outform", "DER"],
            stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        raise InstallError("INVALID_RELEASE_KEY", "The release key could not be read.") from None
    if hashlib.sha256(result.stdout).hexdigest() == REVOKED_RELEASE_KEY:
        raise InstallError("REVOKED_RELEASE_KEY", "The previously shared signing key has been revoked.")


def copy_verified_release(source, destination, manifest):
    if destination.exists():
        raise InstallError("RELEASE_DIRECTORY_EXISTS", "The release destination is already in use.")
    with tempfile.TemporaryDirectory(dir=destination.parent) as work:
        staged = Path(work) / "release"
        staged.mkdir()
        public_directories = set()
        for name in (*manifest["files"], "manifest.json", "manifest.sig"):
            target = inside(staged, name)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(inside(source, name), target)
            if name.startswith(("frontend/", "nginx/", "volumes/")):
                os.chmod(target, 0o644)
                for parent in target.parents:
                    public_directories.add(parent)
                    if parent == staged:
                        break
            if name in manifest["files"] and sha256(target) != manifest["files"][name]:
                raise InstallError("CHECKSUM_MISMATCH", "A release file changed during copying.")
        for directory in public_directories:
            os.chmod(directory, 0o755)
        staged.rename(destination)


def verify_release(root: Path, trusted_key: Path, *, candidate=False, stored_archive=False):
    root = root.resolve()
    if not trusted_key.is_file() or trusted_key.resolve().is_relative_to(root):
        raise InstallError("TRUST_KEY_REQUIRED", "Provide a trusted public key obtained separately from the package.")
    check_release_key(trusted_key, public=True)
    run(["openssl", "pkeyutl", "-verify", "-pubin", "-rawin", "-inkey", trusted_key,
         "-sigfile", root / "manifest.sig", "-in", root / "manifest.json"])
    manifest = read_json(root / "manifest.json")
    expected_format = "kalamapp-release-candidate-v1" if candidate else "kalamapp-release-v1"
    if manifest.get("format") != expected_format or manifest.get("platform") != "ubuntu-24.04-amd64":
        raise InstallError("UNSUPPORTED_RELEASE", "The release format or platform is not supported.")
    files = manifest.get("files")
    if not isinstance(files, dict) or not files:
        raise InstallError("EMPTY_RELEASE", "The release has no verified files.")
    expected = set(files) | {"manifest.json", "manifest.sig"}
    if stored_archive:
        expected.add("release.tar.gz")
    for path in root.rglob("*"):
        if path.is_symlink() or (not path.is_dir() and path.relative_to(root).as_posix() not in expected):
            raise InstallError("UNVERIFIED_INPUT", "The release contains unsigned files or symbolic links.")
    for name, digest in files.items():
        path = inside(root, name)
        if not path.is_file() or sha256(path) != digest:
            raise InstallError("CHECKSUM_MISMATCH", "A release file is missing or damaged.", "Download or copy the same signed release again.")
    if not candidate:
        required = REQUIRED_RELEASE_CHECKS + (("upgrade",) if manifest.get("upgrade_from") else ())
        for check in required:
            digest = manifest.get("evidence", {}).get(check, "")
            if (manifest.get("checks", {}).get(check) != "passed" or len(digest) != 64
                    or any(character not in "0123456789abcdef" for character in digest)):
                raise InstallError("RELEASE_NOT_ACCEPTED", f"Release acceptance is incomplete: {check}.")
    for name in [manifest.get("compose", ""), manifest.get("frontend_index", ""), "env-defaults.json",
                 *manifest.get("install_sql", []), *manifest.get("upgrade_sql", []),
                 *manifest.get("images", []), *manifest.get("debs", []), *manifest.get("python_wheels", []),
                 *[manifest[k] for k in ("transfer_policy", "transfer_signer", "post_import_sql", "transfer_drain_sql") if manifest.get(k)]]:
        if name not in files:
            raise InstallError("UNVERIFIED_INPUT", "A runtime input is absent from the signed file inventory.")
    if not manifest.get("install_sql") or not manifest.get("images"):
        raise InstallError("INCOMPLETE_RELEASE", "Database bootstrap and offline images are required.")
    return manifest


def sanitize_report(report):
    if not isinstance(report, dict) or report.get("format") != "kalamapp-diagnostics-v1":
        raise InstallError("INVALID_REPORT", "The diagnostic report is invalid.")
    import re
    services = []
    for service in report.get("services", [])[:32]:
        if not re.fullmatch(r"[a-z][a-z0-9_-]{0,48}", str(service.get("name", ""))):
            continue
        status = service.get("status")
        services.append({"name": service["name"], "status": status if status in ("healthy", "unhealthy", "running", "stopped", "unknown") else "unknown"})
    return {"format": "kalamapp-diagnostics-v1", "generated_at": report.get("generated_at"),
            "version": re.sub(r"[^0-9.]", "", str(report.get("version", "")))[:40],
            "disk_free_bytes": max(0, min(int(report.get("disk_free_bytes", 0)), 10**18)),
            "last_backup_at": report.get("last_backup_at"), "services": services}
