#!/usr/bin/env python3
"""Verify exact same-run unsigned Windows installer/portable and GitHub release assets.
Never uploads, publishes, writes user data or accepts a tag outside windows-vX.Y.Z.
"""
import argparse
import hashlib
import json
import re
import stat
import tempfile
from pathlib import Path

MAX_EXE = 512 * 1024 * 1024
MAX_MANIFEST = 16 * 1024
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)", re.ASCII)
SHA = re.compile(r"[0-9a-f]{40}", re.ASCII)
HASH = re.compile(r"[0-9a-fA-F]{64}", re.ASCII)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique_pairs(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result


def read_json(path, max_size=1024 * 1024):
    size = regular_size(path)
    require(0 < size <= max_size, "invalid JSON file size")
    return json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_pairs)


def regular_size(path):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "expected ordinary single-linked file")
    return info.st_size


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def validate_version(v):
    require(isinstance(v, str) and len(v) <= 24 and VERSION.fullmatch(v), "invalid version")
    return v


def package_version(package_dir):
    pkg = read_json(package_dir / "package.json")
    lock = read_json(package_dir / "package-lock.json")
    v = validate_version(pkg["version"])
    require(lock["version"] == v and lock["packages"][""]["version"] == v, "package/lock version mismatch")
    return v


def validate_artifact(directory, commit, version):
    require(isinstance(commit, str) and SHA.fullmatch(commit), "invalid expected commit")
    version = validate_version(version)
    require(stat.S_ISDIR(directory.lstat().st_mode), "artifact directory is not ordinary")
    names = [f"TimurBrowser-Setup-{version}.exe", f"TimurBrowser-Portable-{version}.exe"]
    expected = set(names + ["manifest.json"])
    require({p.name for p in directory.iterdir()} == expected, "artifact contents do not match exact Windows-only set")
    manifest = read_json(directory / "manifest.json", MAX_MANIFEST)
    require(isinstance(manifest, dict) and set(manifest) == {"commit", "version", "files"}, "invalid manifest fields")
    require(manifest["commit"] == commit and manifest["version"] == version, "manifest commit/version mismatch")
    entries = manifest["files"]
    require(isinstance(entries, list) and len(entries) == 2, "exactly two executable manifest entries required")
    require(all(isinstance(e, dict) and set(e) == {"name", "bytes", "sha256"} and isinstance(e["name"], str)
                for e in entries), "invalid manifest entry")
    require({e["name"] for e in entries} == set(names), "unexpected executable names")
    assets = []
    for name in names:
        entry = next(e for e in entries if e["name"] == name)
        file = directory / name
        size = regular_size(file)
        require(type(entry["bytes"]) is int and 2 <= size <= MAX_EXE and entry["bytes"] == size, "executable size mismatch")
        with file.open("rb") as stream:
            require(stream.read(2) == b"MZ", "expected Windows executable header")
        expected_hash = entry["sha256"]
        require(isinstance(expected_hash, str) and HASH.fullmatch(expected_hash), "invalid executable digest")
        digest = sha256(file)
        require(digest == expected_hash.lower(), "executable SHA-256 mismatch")
        assets.append({"name": name, "bytes": size, "sha256": digest})
    manifest_path = directory / "manifest.json"
    assets.append({"name": "manifest.json", "bytes": regular_size(manifest_path), "sha256": sha256(manifest_path)})
    return {"commit": commit, "version": version, "tag": "windows-v" + version, "assets": assets}


def validate_release(release, expected, draft):
    require(isinstance(release, dict), "invalid GitHub release response")
    require(release.get("tag_name") == expected["tag"], "release tag mismatch")
    require(release.get("target_commitish") == expected["commit"], "release target mismatch")
    require(release.get("draft") is draft and release.get("prerelease") is False, "release state mismatch")
    assets = release.get("assets")
    require(isinstance(assets, list) and len(assets) == len(expected["assets"]), "unexpected released assets")
    require(all(isinstance(a, dict) and isinstance(a.get("name"), str) for a in assets), "invalid released asset")
    require({a["name"] for a in assets} == {a["name"] for a in expected["assets"]}, "release asset names mismatch")
    for item in expected["assets"]:
        a = next(a for a in assets if a["name"] == item["name"])
        require(a.get("state") == "uploaded" and type(a.get("size")) is int and a["size"] == item["bytes"],
                "release asset state/size mismatch")
        require(a.get("digest") == "sha256:" + item["sha256"], "release asset digest missing or different")


def self_test():
    from copy import deepcopy
    commit = "a" * 40
    version = "0.1.1"
    count = 0

    def rejects(fn):
        nonlocal count
        try:
            fn()
        except (ValueError, KeyError, TypeError, OSError):
            count += 1
        else:
            raise AssertionError("invalid test unexpectedly passed")

    with tempfile.TemporaryDirectory(prefix="timurbrowser-manifest-fixture-") as tmp:
        folder = Path(tmp)
        names = [f"TimurBrowser-Setup-{version}.exe", f"TimurBrowser-Portable-{version}.exe"]
        files = []
        for i, name in enumerate(names):
            p = folder / name
            p.write_bytes(b"MZ" + bytes([i]) * 12)
            files.append({"name": name, "bytes": p.stat().st_size, "sha256": sha256(p)})
        manifest = {"commit": commit, "version": version, "files": files}
        mf = folder / "manifest.json"

        def write_manifest(m):
            mf.write_text(json.dumps(m), encoding="utf-8-sig")

        write_manifest(manifest)
        result = validate_artifact(folder, commit, version)
        require(result["tag"] == "windows-v0.1.1", "unexpected Windows tag")
        count += 1
        rejects(lambda: validate_artifact(folder, "b" * 40, version))
        rejects(lambda: validate_artifact(folder, commit, "v0.1.1"))
        rejects(lambda: validate_artifact(folder, commit, "../0.1.1"))
        extra = folder / "bad.apk"
        extra.write_bytes(b"fixture")
        rejects(lambda: validate_artifact(folder, commit, version))
        extra.unlink()
        for key, value in [("name", "../evil.exe"), ("bytes", 100), ("sha256", "0" * 64)]:
            bad = deepcopy(manifest)
            bad["files"][0][key] = value
            write_manifest(bad)
            rejects(lambda: validate_artifact(folder, commit, version))
        write_manifest(manifest)
        p = folder / names[0]
        good = p.read_bytes()
        p.write_bytes(b"XX" + good[2:])
        rejects(lambda: validate_artifact(folder, commit, version))
        p.write_bytes(good)
        result = validate_artifact(folder, commit, version)
        base = {"tag_name": result["tag"], "target_commitish": commit, "draft": True, "prerelease": False,
                "assets": [{"name": a["name"], "size": a["bytes"], "digest": "sha256:" + a["sha256"],
                            "state": "uploaded"} for a in result["assets"]]}
        validate_release(base, result, True)
        count += 1
        published = deepcopy(base)
        published["draft"] = False
        validate_release(published, result, False)
        count += 1
        for key, value in [("tag_name", "v0.1.1"), ("target_commitish", "b" * 40), ("draft", False), ("prerelease", True)]:
            bad = deepcopy(base)
            bad[key] = value
            rejects(lambda: validate_release(bad, result, True))
        for key, value in [("digest", None), ("digest", "sha256:" + "0"*64), ("name", "Android.apk"),
                           ("size", 999), ("state", "new")]:
            bad = deepcopy(base)
            bad["assets"][0][key] = value
            rejects(lambda: validate_release(bad, result, True))
    print(f"PASS: {count} release manifest/asset policy cases (synthetic files only)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--artifact-dir", type=Path)
    parser.add_argument("--commit")
    parser.add_argument("--release-json", type=Path)
    parser.add_argument("--release-state", choices=("draft", "published"))
    args = parser.parse_args()
    if args.self_test:
        require(args.artifact_dir is None and args.commit is None and args.release_json is None and args.release_state is None,
                "self-test is independent")
        self_test()
        return
    require(args.artifact_dir is not None and args.commit is not None, "artifact directory and expected commit required")
    require((args.release_json is None) == (args.release_state is None), "release JSON/state must be paired")
    version = package_version(Path(__file__).resolve().parents[1])
    verified = validate_artifact(args.artifact_dir, args.commit, version)
    if args.release_json is not None:
        release = read_json(args.release_json)
        validate_release(release, verified, args.release_state == "draft")
    print(json.dumps(verified, sort_keys=True))


if __name__ == "__main__":
    main()
