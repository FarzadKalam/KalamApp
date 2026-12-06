"""Build on a controlled Linux builder, never on a customer's server.

Use a staged candidate for isolated testing. Customer releases require the
acceptance report and the exact inputs from that test.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tarfile
import tempfile
from common import InstallError, REQUIRED_RELEASE_CHECKS, atomic_json, check_release_key, inside, read_json, run, sha256
from release_inputs import check_runtime_inputs


def release_checks(proof_path, spec, files, spec_checksum, stage):
    proof = read_json(proof_path)
    if proof.get("version") != spec["version"] or proof.get("commit_sha") != spec["commit_sha"]:
        raise InstallError("PROOF_VERSION_MISMATCH", "Acceptance results belong to another release.")
    if proof.get("files") != files:
        raise InstallError("UNTESTED_FILES", "Staged files differ from the tested file inventory.")
    if proof.get("spec_checksum") != spec_checksum:
        raise InstallError("UNTESTED_SPEC", "The release specification differs from the one tested.")
    required = REQUIRED_RELEASE_CHECKS + (("upgrade",) if spec.get("upgrade_from") else ())
    checks = {}
    evidence = {}
    for name in (*required, "tenant_transfer"):
        result = proof.get(name, {})
        if result.get("passed") is not True:
            if name == "tenant_transfer":
                checks[name] = "pending"
                continue
            raise InstallError("ACCEPTANCE_REQUIRED", f"Acceptance is incomplete: {name}.")
        path = inside(proof_path.parent, result.get("report", ""))
        if path.resolve().is_relative_to(stage) or not path.is_file() or not path.stat().st_size or sha256(path) != result.get("sha256"):
            raise InstallError("ACCEPTANCE_EVIDENCE_REQUIRED", f"Evidence is missing or changed: {name}.")
        checks[name] = "passed"
        evidence[name] = result["sha256"]
    if checks["tenant_transfer"] == "passed" and any(not spec.get(key) for key in ("transfer_policy", "transfer_signer", "post_import_sql", "transfer_drain_sql")):
        raise InstallError("TRANSFER_INPUTS_REQUIRED", "Tenant transfer requires its complete reviewed runtime configuration.")
    return checks, evidence


def package(stage: Path, spec_path: Path, signing_key: Path, output: Path, *, proof_path=None, candidate=False):
    stage = stage.resolve()
    output = output.resolve()
    signing_key = signing_key.resolve()
    if candidate == bool(proof_path):
        raise InstallError("ACCEPTANCE_REQUIRED", "Choose --acceptance for delivery or --candidate for an isolated test.")
    if output.is_relative_to(stage) or signing_key.is_relative_to(stage):
        raise InstallError("INVALID_RELEASE_PATH", "Keep the output and signing key outside staging.")
    if proof_path and proof_path.resolve().is_relative_to(stage):
        raise InstallError("INVALID_RELEASE_PATH", "Keep acceptance evidence outside staging.")
    if signing_key.is_relative_to(Path(__file__).resolve().parents[2]):
        raise InstallError("EXTERNAL_SIGNING_KEY_REQUIRED", "Keep the private signing key outside the repository.")
    check_release_key(signing_key, public=False)
    checksum = output.with_suffix(output.suffix + ".sha256")
    if output.exists() or checksum.exists():
        raise InstallError("IMMUTABLE_RELEASE", "Choose an unused archive destination.")
    spec = read_json(spec_path)
    if (not re.fullmatch(r"[a-f0-9]{40}", spec.get("commit_sha", ""))
            or not re.fullmatch(r"\d+\.\d+\.\d+", spec.get("version", ""))
            or not re.fullmatch(r"\d+", spec.get("schema_version", ""))):
        raise InstallError("INVALID_RELEASE_ID", "Provide the deployed commit SHA, application version and verified schema phase.")
    files = {}
    forbidden = re.compile(r"(^|/)(\.env[^/]*|.*\.(?:pem|key)|customer\.env|.*\.dump|.*\.pgpass|.*\.pyc)$", re.I)
    for path in sorted(stage.rglob("*")):
        name = path.relative_to(stage).as_posix()
        if path.is_symlink() or forbidden.search(name) or name == "acceptance.json":
            raise InstallError("PRIVATE_FILE_IN_RELEASE", "A private file or symlink is present in the shared release.")
        if path.is_file() and name not in ("manifest.json", "manifest.sig"):
            files[name] = sha256(path)
    check_runtime_inputs(stage, spec, files)
    spec_checksum = hashlib.sha256(json.dumps(spec, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    checks, evidence = ({}, {}) if candidate else release_checks(proof_path.resolve(), spec, files, spec_checksum, stage)
    release_format = "kalamapp-release-candidate-v1" if candidate else "kalamapp-release-v1"
    manifest = {**spec, "format": release_format, "platform": "ubuntu-24.04-amd64", "checks": checks,
                "evidence": evidence, "spec_checksum": spec_checksum, "files": files}
    atomic_json(stage / "manifest.json", manifest, 0o644)
    run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", signing_key, "-in", stage / "manifest.json", "-out", stage / "manifest.sig"])
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as work:
        temporary = Path(work) / "release.tar.gz"
        with tarfile.open(temporary, "w:gz", compresslevel=3) as archive:
            for name in [*files, "manifest.json", "manifest.sig"]:
                archive.add(inside(stage, name), arcname=name, recursive=False)
        temporary_checksum = Path(work) / "release.sha256"
        temporary_checksum.write_text(sha256(temporary) + "  " + output.name + "\n", encoding="utf-8")
        os.link(temporary, output)
        try:
            os.link(temporary_checksum, checksum)
        except OSError:
            output.unlink()
            raise
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", required=True, type=Path)
    parser.add_argument("--spec", required=True, type=Path)
    parser.add_argument("--signing-key", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--acceptance", type=Path)
    mode.add_argument("--candidate", action="store_true")
    args = parser.parse_args()
    try:
        package(args.stage, args.spec, args.signing_key, args.output, proof_path=args.acceptance, candidate=args.candidate)
        print("Candidate signed for isolated testing." if args.candidate else "Accepted release signed and packaged.")
    except InstallError as error:
        parser.exit(1, f"{error.code}: {error.message}\n{error.action}\n")
    except (OSError, ValueError, KeyError, TypeError):
        parser.exit(1, "INVALID_RELEASE_INPUT: Check staging, metadata and destination permissions.\n")
