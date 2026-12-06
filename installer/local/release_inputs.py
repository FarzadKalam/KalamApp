"""Validate the offline inputs independently of the acceptance report."""
from __future__ import annotations

import hashlib
import json
import re
import tarfile

from common import InstallError, inside, read_json, sha256


CORE_SERVICES = {"db", "auth", "rest", "realtime", "storage", "functions", "kong", "frontend"}
CENTRAL_FIELDS = ("version", "commit_sha", "dependency_checksum", "schema_inventory")


def check_provenance(stage, spec):
    central = read_json(stage / "frontend" / "central-release.json")
    version = read_json(stage / "frontend" / "version.json")
    if (central.get("format") != "kalamapp-central-release-v1"
            or central.get("dirty") is not False
            or version.get("version") != spec["version"]
            or any(central.get(k) != spec.get(k) for k in CENTRAL_FIELDS)):
        raise InstallError("FRONTEND_RELEASE_MISMATCH", "Use the clean frontend artifact and its exact release provenance.")
    inventory = central.get("schema_inventory") or {}
    if sha256(stage / "sql" / "bootstrap.sql") != inventory.get("database_v1_bootstrap_clean.sql"):
        raise InstallError("BOOTSTRAP_MISMATCH", "The clean database bootstrap differs from the central release.")


def image_inventory(stage, archives):
    found = {}
    try:
        for name in archives:
            entries, configs, images = {}, {}, None
            with tarfile.open(inside(stage, name), "r|*") as archive:
                for entry in archive:
                    if entry.name in entries:
                        raise ValueError("Duplicate archive paths")
                    entries[entry.name] = entry.size if entry.isfile() else 0
                    if not entry.isfile() or entry.size > 16 * 1024 * 1024:
                        continue
                    if entry.name == "manifest.json":
                        if entry.size > 1024 * 1024:
                            raise ValueError("Invalid Docker manifest")
                        with archive.extractfile(entry) as stream:
                            images = json.load(stream)
                    elif entry.name.endswith(".json") or entry.name.startswith("blobs/sha256/"):
                        with archive.extractfile(entry) as stream:
                            raw = stream.read()
                        if not raw.lstrip().startswith(b"{"):
                            continue
                        metadata = json.loads(raw)
                        if metadata.get("os") == "linux" and metadata.get("architecture") == "amd64":
                            configs[entry.name] = "sha256:" + hashlib.sha256(raw).hexdigest()
            if not images:
                raise ValueError("Missing Docker image manifest")
            for image in images:
                image_id = configs[image["Config"]]
                if not image["Layers"] or any(not entries[layer] for layer in image["Layers"]):
                    raise ValueError("Missing image layers")
                for tag in image.get("RepoTags") or []:
                    if tag in found:
                        raise ValueError("Duplicate image tag")
                    found[tag] = image_id
    except (OSError, ValueError, TypeError, KeyError, tarfile.TarError):
        raise InstallError("INVALID_IMAGE_ARCHIVE", "The Docker archive is incomplete or incompatible with Ubuntu amd64.") from None
    return found


def check_image_archives(stage, spec):
    expected = spec.get("image_ids", {})
    if not expected or any(not re.fullmatch(r"sha256:[a-f0-9]{64}", value) for value in expected.values()):
        raise InstallError("UNPINNED_IMAGE", "Record the immutable ID of every offline service image.")
    found = image_inventory(stage, spec["images"])
    if found != expected:
        raise InstallError("IMAGE_INVENTORY_MISMATCH", "The Docker archives differ from the declared tag and image ID inventory.")


def check_runtime_inputs(stage, spec, files):
    required = [
        "bootstrap.py", "installer/local/cli.py", "installer/local/install.sh", "env-defaults.json",
        "frontend/central-release.json", "frontend/version.json", "frontend/sw.js",
        "sql/bootstrap.sql", "sql/local-policy.sql", spec["compose"], spec["frontend_index"],
        *spec["install_sql"], *spec.get("upgrade_sql", []), *spec["images"],
        *spec["debs"], *spec["python_wheels"],
        *spec.get("runtime_assets", []),
        *(spec[key] for key in ("transfer_policy", "transfer_signer", "post_import_sql", "transfer_drain_sql") if spec.get(key)),
    ]
    if any(name not in files for name in required):
        raise InstallError("MISSING_RELEASE_INPUT", "A required offline runtime file is missing.")
    if (spec["install_sql"][:2] != ["sql/bootstrap.sql", "sql/local-policy.sql"]
            or not spec["images"] or not spec["debs"] or not spec["python_wheels"]
            or not CORE_SERVICES.issubset(spec["required_services"])):
        raise InstallError("INCOMPLETE_RELEASE", "Supply the bootstrap, images, offline dependencies and required services.")
    check_provenance(stage, spec)
    check_image_archives(stage, spec)
