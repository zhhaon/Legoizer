"""Portable package integrity, isolated run inputs, and cross-process records."""
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import zipfile

import pytest
import yaml

from studio.backend.config import REPO_ROOT
from studio.backend.executor import package


def make_package(tmp_path, client, graph):
    exported = client.post('/api/graph/export', json=graph).json()
    files = {name + '.yaml': yaml.safe_dump(exported[name]).encode() for name in ('model', 'exp', 'data', 'embed')}
    files.update({'prepare.json': json.dumps(exported['plan']).encode(), 'graph.json': json.dumps(graph).encode()})
    manifest = {'format_version': 1, 'revision': package.source_revision(),
                'files': {name: hashlib.sha256(content).hexdigest() for name, content in files.items()},
                'dependencies': {name: hashlib.sha256((REPO_ROOT / name).read_bytes()).hexdigest()
                                 for name in ('requirements.txt', 'constraints-python311.txt', 'studio/backend/requirements.txt')}}
    files['manifest.json'] = json.dumps(manifest).encode()
    archive = tmp_path / 'job.zip'
    def write():
        with zipfile.ZipFile(archive, 'w') as target:
            for name, content in files.items(): target.writestr('config/exported/job/' + name, content)
    write()
    return archive, files, write


def test_package_integrity_and_traversal(tmp_path, client, naml_graph):
    archive, files, write = make_package(tmp_path, client, naml_graph)
    manifest, result = package.read_package(archive)
    assert set(result) == package.FILES
    files['model.yaml'] += b'\n# changed'
    write()
    with pytest.raises(ValueError, match='Checksum mismatch'): package.read_package(archive)
    files['model.yaml'] = result['model.yaml']
    manifest['revision'] = '0' * 40
    files['manifest.json'] = json.dumps(manifest).encode(); write()
    assert package.read_package(archive)[0]['revision'] == '0' * 40
    files['../unsafe'] = b'x'; write()
    with pytest.raises(ValueError, match='Unsafe'): package.read_package(archive)


def test_source_and_dependency_metadata_do_not_block_newer_runtimes(tmp_path, client, naml_graph):
    archive, files, write = make_package(tmp_path, client, naml_graph)
    manifest = json.loads(files['manifest.json'])
    manifest['dependencies']['requirements.txt'] = '0' * 64
    files['manifest.json'] = json.dumps(manifest).encode(); write()
    assert package.read_package(archive)[1]['graph.json'] == files['graph.json']


def test_bundle_reuses_executor_and_does_not_modify_export(tmp_path, client, naml_graph, monkeypatch):
    from studio.backend.executor import executor
    from studio.backend.schemas.graph import GraphJson
    archive, _, _ = make_package(tmp_path, client, naml_graph)
    before = archive.read_bytes()
    _, files = package.read_package(archive)
    # Exercise real compilation/config validation, but do not start a training thread.
    monkeypatch.setattr(threading.Thread, 'start', lambda self: None)
    monkeypatch.setattr(executor, 'RUNS_DIR', tmp_path)
    monkeypatch.setattr(executor, '_RUNS', {})
    monkeypatch.setattr(executor, '_OWNED_RUNS', set())
    record = executor._start(GraphJson.model_validate(naml_graph), 'train', bundle_files=files)
    assert record.config['worker_pid'] == os.getpid()
    assert executor._external_alive(record)
    assert record.config['model_yaml'] in record.command
    folder = (REPO_ROOT / record.config['prepared_data']).parent
    assert (folder / 'graph.json').read_bytes() == files['graph.json']
    assert yaml.safe_load((folder / 'exp.yaml').read_text())['studio_run_id'] == record.run_id
    assert archive.read_bytes() == before
    import shutil
    shutil.rmtree(folder)


def test_external_records_refresh_after_completion(tmp_path, monkeypatch):
    from studio.backend.executor import executor
    from studio.backend.schemas.runs import RunRecord
    monkeypatch.setattr(executor, 'RUNS_DIR', tmp_path)
    monkeypatch.setattr(executor, '_RUNS', {})
    monkeypatch.setattr(executor, '_OWNED_RUNS', set())
    record = RunRecord(run_id='a' * 12, status='running', config={'worker_pid': os.getpid(), 'worker_start': Path(f'/proc/{os.getpid()}/stat').read_text().split()[21]})
    executor._persist(record)
    assert executor.get_run(record.run_id).status == 'running'
    record.status = 'completed'; record.metrics = {'AUC': 0.5}
    executor._persist(record)
    assert executor.get_run(record.run_id).metrics == {'AUC': 0.5}


def test_cli_cancel_signals_only_its_worker(tmp_path, monkeypatch):
    from studio.backend.executor import job
    child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])
    try:
        run_id = 'b' * 12
        record = {'run_id': run_id, 'kind': 'train', 'status': 'running', 'config': {
            'worker_pid': child.pid, 'worker_start': Path(f'/proc/{child.pid}/stat').read_text().split()[21]}}
        (tmp_path / f'{run_id}.json').write_text(json.dumps(record))
        monkeypatch.setattr(job, 'RUNS_DIR', tmp_path)
        monkeypatch.setattr(sys, 'argv', ['job', 'cancel', run_id])
        assert job.main() == 0
        assert child.wait(timeout=5) == -signal.SIGTERM
    finally:
        if child.poll() is None: child.kill(); child.wait()
