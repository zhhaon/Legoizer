"""Versioned, checksum-verified configuration packages. Never extract arbitrary ZIP paths."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
import zipfile
from pathlib import Path, PurePosixPath

from studio.backend.config import REPO_ROOT

FILES = {'model.yaml', 'exp.yaml', 'data.yaml', 'embed.yaml', 'prepare.json', 'graph.json'}
MAX_PACKAGE_BYTES = 16 * 1024 * 1024


def source_revision() -> str:
    # Metadata for diagnostics only; exports are not tied to a checkout version.
    try:
        return subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=REPO_ROOT, text=True, stderr=subprocess.DEVNULL).strip()
    except (subprocess.CalledProcessError, OSError):
        return 'unknown'



def read_package(archive: Path) -> tuple[dict, dict[str, bytes]]:
    if archive.stat().st_size > 32 * 1024 * 1024:
        raise ValueError("Configuration archive exceeds 32 MiB.")
    with zipfile.ZipFile(archive) as source:
        entries = source.infolist()
        if sum(e.file_size for e in entries) > MAX_PACKAGE_BYTES:
            raise ValueError('Configuration package exceeds 16 MiB; do not include datasets or weights.')
        if len(entries) > 128:
            raise ValueError("Too many ZIP entries.")
        names = [e.filename for e in entries]
        if len(names) != len(set(names)):
            raise ValueError('Duplicate ZIP paths.')
        for name in names:
            path = PurePosixPath(name)
            if path.is_absolute() or '..' in path.parts or '\\' in name:
                raise ValueError('Unsafe ZIP path.')
        manifests = [name for name in names if name.endswith('/manifest.json') or name == 'manifest.json']
        if len(manifests) != 1:
            raise ValueError('Expected one manifest.json. Export a new training package.')
        manifest_path = PurePosixPath(manifests[0])
        manifest = json.loads(source.read(str(manifest_path)))
        if manifest.get('format_version') != 1:
            raise ValueError('Unsupported package format.')
        checksums = manifest.get('files', {})
        if set(checksums) not in (FILES, FILES | {'credentials.json'}):
            raise ValueError('Manifest must cover all six configuration files.')
        files = {}
        for name in checksums:
            content = source.read(str(manifest_path.parent / name))
            if hashlib.sha256(content).hexdigest() != checksums[name]:
                raise ValueError(f'Checksum mismatch: {name}')
            files[name] = content
        if 'credentials.json' in files:
            package_token(files)  # Validate before launching any process.
        # Source/dependency metadata describes the export, but does not prohibit
        # using a newer runtime. Graph/schema/config validation still runs normally.
        return manifest, files


def package_token(files: dict[str, bytes]) -> str | None:
    content = files.get('credentials.json')
    if content is None:
        return None
    try:
        value = json.loads(content)
        token = value.get('hf_token') if isinstance(value, dict) else None
        if isinstance(token, str) and re.fullmatch(r'hf_[A-Za-z0-9]{8,256}', token):
            return token
    except (ValueError, UnicodeError):
        pass
    raise ValueError('Invalid Hugging Face credentials in package.')
