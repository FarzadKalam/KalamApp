"""Offline release gates exercised with synthetic files and a disposable key."""
import hashlib
import io
import json
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from bootstrap import unpack_verified
from common import InstallError, REQUIRED_RELEASE_CHECKS, check_release_key, sha256, verify_release
from package_release import package
from release_inputs import CORE_SERVICES, check_image_archives
from cli import Installer


def json_file(path, data):
    path.write_text(json.dumps(data), encoding="utf-8")


@unittest.skipUnless(shutil.which("openssl"), "OpenSSL required for release signing tests")
class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.stage = self.root / "stage"
        self.stage.mkdir()
        self.private = self.root / "key.pem"
        self.public = self.root / "key.pub"
        key = Ed25519PrivateKey.generate()
        self.private.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        self.public.write_bytes(key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
        for name in ("compose.yml", "env-defaults.json", "bootstrap.py", "installer/local/install.sh",
                     "installer/local/cli.py", "sql/bootstrap.sql", "sql/local-policy.sql",
                     "frontend/index.html", "frontend/sw.js", "packages/docker.deb", "packages/crypto.whl"):
            path = self.stage / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"test fixture")
        config = b'{"architecture":"amd64","os":"linux"}'
        image = "test/image:test"
        images = self.stage / "images.tar.gz"
        with tarfile.open(images, "w:gz") as archive:
            files = {"manifest.json": json.dumps([{"Config": "config.json", "RepoTags": [image], "Layers": ["layer.tar"]}]).encode(),
                     "config.json": config, "layer.tar": b"layer bytes"}
            for name, body in files.items():
                info = tarfile.TarInfo(name)
                info.size = len(body)
                archive.addfile(info, io.BytesIO(body))
        self.spec = {"version": "4.3.3", "commit_sha": "1" * 40, "schema_version": "620", "dependency_checksum": "2" * 64,
                     "schema_inventory": {"database_v1_bootstrap_clean.sql": sha256(self.stage / "sql/bootstrap.sql")},
                     "compose": "compose.yml", "frontend_index": "frontend/index.html",
                     "install_sql": ["sql/bootstrap.sql", "sql/local-policy.sql"], "images": [images.name],
                     "debs": ["packages/docker.deb"], "python_wheels": ["packages/crypto.whl"],
                     "required_services": sorted(CORE_SERVICES), "image_ids": {image: "sha256:" + hashlib.sha256(config).hexdigest()}}
        self.spec_path = self.root / "spec.json"
        json_file(self.spec_path, self.spec)
        json_file(self.stage / "frontend/central-release.json",
                  {**self.spec, "format": "kalamapp-central-release-v1", "dirty": False})
        json_file(self.stage / "frontend/version.json", {"version": self.spec["version"]})

    def test_candidate_cannot_be_delivered_and_evidence_is_bound_to_files(self):
        candidate_archive = self.root / "candidate.tar.gz"
        candidate = package(self.stage, self.spec_path, self.private, candidate_archive, candidate=True)
        with self.assertRaisesRegex(InstallError, "format or platform"):
            verify_release(self.stage, self.public)
        with self.assertRaisesRegex(ValueError, "format is unsupported"):
            unpack_verified(candidate_archive, self.public, self.root / "rejected")
        self.assertEqual(unpack_verified(candidate_archive, self.public, self.root / "candidate", candidate=True), candidate)
        self.assertEqual(verify_release(self.stage, self.public, candidate=True), candidate)
        evidence = self.root / "test.log"
        evidence.write_text("Controlled test result", encoding="utf-8")
        report = self.root / "acceptance.json"
        proof = {key: candidate[key] for key in ("version", "commit_sha", "files", "spec_checksum")}
        proof.update({name: {"passed": True, "report": evidence.name, "sha256": sha256(evidence)}
                      for name in REQUIRED_RELEASE_CHECKS})
        json_file(report, proof)
        output = self.root / "release.tar.gz"
        evidence.write_text("Changed after acceptance", encoding="utf-8")
        with self.assertRaisesRegex(InstallError, "Evidence is missing or changed"):
            package(self.stage, self.spec_path, self.private, output, proof_path=report)
        self.assertFalse(output.exists())
        evidence.write_text("Controlled test result", encoding="utf-8")
        delivered = package(self.stage, self.spec_path, self.private, output, proof_path=report)
        self.assertEqual(verify_release(self.stage, self.public), delivered)
        self.assertEqual(delivered["checks"]["tenant_transfer"], "pending")

    def test_placeholder_image_cannot_be_packaged(self):
        with tarfile.open(self.stage / self.spec["images"][0], "w:gz"):
            pass
        with self.assertRaisesRegex(InstallError, "Docker archive is incomplete"):
            check_image_archives(self.stage, self.spec)

    def test_modified_stage_cannot_use_prior_acceptance(self):
        candidate = package(self.stage, self.spec_path, self.private, self.root / "candidate.tar.gz", candidate=True)
        report = self.root / "acceptance.json"
        json_file(report, {key: candidate[key] for key in ("version", "commit_sha", "files", "spec_checksum")})
        (self.stage / "env-defaults.json").write_text("Changed after testing", encoding="utf-8")
        with self.assertRaisesRegex(InstallError, "Staged files differ"):
            package(self.stage, self.spec_path, self.private, self.root / "release.tar.gz", proof_path=report)

    def test_known_signing_key_is_revoked(self):
        key = Path(__file__).parent / "fixtures" / "revoked-release-signing.pub"
        with self.assertRaisesRegex(InstallError, "has been revoked"):
            check_release_key(key, public=True)
        with self.assertRaisesRegex(ValueError, "has been revoked"):
            unpack_verified(self.root / "invalid.tar.gz", key, self.root / "rejected")


class LocalComposeTests(unittest.TestCase):
    def test_backend_cannot_join_frontend_network(self):
        with tempfile.TemporaryDirectory() as root:
            installer = Installer(Path(root))
            config = {"services": {"functions": {"networks": {"public": {}}}},
                      "networks": {"public": {"internal": False}}}
            with patch.object(installer, "compose", return_value=json.dumps(config)):
                with self.assertRaisesRegex(InstallError, "isolated internal networks"):
                    installer.validate_compose({"required_services": ["functions"]})
