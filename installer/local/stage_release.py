"""Combine a clean frontend artifact and Ubuntu runtime inputs into a fresh stage."""
from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import sys
import tempfile

sys.dont_write_bytecode = True

from common import InstallError, atomic_json, inside, read_json
from release_inputs import CENTRAL_FIELDS, check_runtime_inputs, image_inventory


INSTALLER = Path(__file__).resolve().parents[1]


def stage_release(frontend, runtime, config, stage, spec_output):
    inputs = (frontend.resolve(), runtime.resolve())
    stage, spec_output = stage.resolve(), spec_output.resolve()
    if (stage.exists() or spec_output.exists() or spec_output.is_relative_to(stage)
            or any(stage.is_relative_to(root) or spec_output.is_relative_to(root) for root in inputs)):
        raise InstallError("STAGE_ALREADY_EXISTS", "Use fresh staging and specification paths outside the inputs.")
    if any(path.is_symlink() for root in inputs for path in root.rglob("*")):
        raise InstallError("SYMLINK_NOT_ALLOWED", "Staging inputs must contain ordinary files.")
    spec = read_json(config)
    central = read_json(frontend / "central-release.json")
    spec.update({field: central[field] for field in CENTRAL_FIELDS})
    stage.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=stage.parent) as work:
        destination = Path(work) / "release"
        shutil.copytree(runtime, destination)
        if spec["compose"] == "compose.yml" and not (destination / "compose.yml").exists():
            shutil.copyfile(INSTALLER / "docker" / "docker-compose.customer.yml", destination / "compose.yml")
            nginx = destination / "nginx" / "local.conf"
            nginx.parent.mkdir(exist_ok=True)
            shutil.copyfile(INSTALLER / "docker" / "local-nginx.conf", nginx)
            spec["runtime_assets"] = [
                "nginx/local.conf", "volumes/api/kong.yml", "volumes/db/roles.sql",
                "volumes/db/jwt.sql", "volumes/db/realtime.sql", "volumes/db/webhooks.sql",
                "volumes/functions/main/index.ts",
            ]
            if not any(path.is_file() for path in (destination / "volumes" / "deno-cache").rglob("*")):
                raise InstallError("MISSING_EDGE_CACHE", "Include the tested Deno cache for the offline Edge runtime.")
        shutil.copytree(frontend, destination / "frontend")
        local = destination / "installer" / "local"
        local.mkdir(parents=True)
        for name in ("bootstrap.py", "INSTALL_FA.md", "TROUBLESHOOTING_FA.md"):
            shutil.copyfile(INSTALLER / name, destination / name)
        for path in (INSTALLER / "local").iterdir():
            if path.suffix in {".py", ".sh"} and path.is_file():
                shutil.copyfile(path, local / path.name)
        shutil.copyfile(INSTALLER / "local" / "env-defaults.json", destination / "env-defaults.json")
        policy = inside(destination, "sql/local-policy.sql")
        policy.parent.mkdir(exist_ok=True)
        shutil.copyfile(INSTALLER / "sql" / "local-policy.sql", policy)
        for field, directory, pattern in (("debs", "debs", "*.deb"), ("python_wheels", "wheels", "*.whl")):
            if not spec.get(field):
                spec[field] = sorted(path.relative_to(destination).as_posix() for path in (destination / directory).glob(pattern))
        if not spec.get("image_ids"):
            spec["image_ids"] = image_inventory(destination, spec["images"])
        files = {path.relative_to(destination).as_posix() for path in destination.rglob("*") if path.is_file()}
        check_runtime_inputs(destination, spec, files)
        destination.rename(stage)
    atomic_json(spec_output, spec, 0o644)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("frontend", "runtime", "config", "stage", "spec-output"):
        parser.add_argument("--" + arg, type=Path, required=True)
    args = parser.parse_args()
    try:
        stage_release(args.frontend, args.runtime, args.config, args.stage, args.spec_output)
    except InstallError as error:
        parser.exit(1, f"{error.code}: {error.message}\n")
    except (OSError, ValueError, KeyError, TypeError):
        parser.exit(1, "INVALID_STAGE_INPUT: Check the runtime files and release configuration.\n")
