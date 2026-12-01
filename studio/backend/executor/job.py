"""Detached CLI tasks using the same executor and records as the Studio API."""
from __future__ import annotations

import argparse
import json
import os
import re
import signal
import subprocess
import sys
import time
import uuid
import zipfile
from pathlib import Path

from studio.backend.config import REPO_ROOT, RUNS_DIR
from studio.backend.executor.package import read_package

TERMINAL = {'completed', 'failed', 'cancelled'}


def run_path(run_id: str) -> Path:
    if not re.fullmatch('[a-f0-9]{12}', run_id):
        raise ValueError('Invalid run ID.')
    return RUNS_DIR / f'{run_id}.json'


def read_record(run_id: str) -> dict:
    record = json.loads(run_path(run_id).read_text())
    if record['status'] not in TERMINAL:
        from studio.backend.schemas.runs import RunRecord
        from studio.backend.executor.executor import _external_alive
        if not _external_alive(RunRecord.model_validate(record)):
            record.update(status='failed', error='Task worker is no longer running. Inspect launch.log.')
    return record


def worker(archive: Path, run_id: str) -> int:
    _, files = read_package(archive)
    from studio.backend.schemas.graph import GraphJson
    from studio.backend.executor import executor
    graph = GraphJson.model_validate_json(files['graph.json'])
    active = [None]

    def stop(signum, frame):
        record = active[0] or executor._RUNS.get(run_id)
        if record is not None:
            executor.cancel(record.run_id)
        raise SystemExit(130)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    record = executor._start(graph, 'train', bundle_files=files, run_id=run_id, hf_token=os.environ.get('HF_TOKEN'))
    active[0] = record
    while record.status not in TERMINAL:
        time.sleep(0.25)
    return 0 if record.status == 'completed' else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='action', required=True)
    for name in ('train', '_worker'):
        p = sub.add_parser(name)
        p.add_argument('--bundle', required=True, type=Path)
        if name == '_worker': p.add_argument('--run-id', required=True)
    for name in ('status', 'logs', 'cancel', 'result'):
        p = sub.add_parser(name)
        p.add_argument('run_id')
        if name == 'logs': p.add_argument('--follow', action='store_true')
        if name == 'result': p.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.action == '_worker':
        run_path(args.run_id)
        return worker(args.bundle, args.run_id)
    if args.action == 'train':
        # Verify everything before a detached process is created.
        from studio.backend.schemas.graph import GraphJson
        _, files = read_package(args.bundle)
        GraphJson.model_validate_json(files['graph.json'])
        run_id = uuid.uuid4().hex[:12]
        directory = RUNS_DIR / run_id
        directory.mkdir()
        # Preserve the source package even if the upload is deleted or replaced.
        import shutil
        archive = directory / 'source.zip'
        shutil.copyfile(args.bundle, archive)
        with (directory / 'launch.log').open('wb') as log:
            process = subprocess.Popen([sys.executable, '-u', '-m', 'studio.backend.executor.job', '_worker', '--bundle', str(archive), '--run-id', run_id],
                                       cwd=REPO_ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
        deadline = time.monotonic() + 60
        while not run_path(run_id).is_file():
            if process.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError(f'Worker failed to start or is still initializing. Run ID: {run_id}; inspect {directory / "launch.log"}.')
            time.sleep(0.2)
        print(json.dumps({'run_id': run_id, 'status': 'submitted', 'log': str(directory / 'stdout.log')}, indent=2))
        return 0
    record = read_record(args.run_id)
    if args.action == 'status':
        print(json.dumps({k: record.get(k) for k in ('run_id', 'status', 'exit_code', 'error', 'metrics', 'signature', 'config')}, indent=2))
    elif args.action == 'cancel':
        if record['status'] not in TERMINAL:
            os.kill(record['config']['worker_pid'], signal.SIGTERM)
        print(args.run_id)
    elif args.action == 'logs':
        offset = 0
        while True:
            record = read_record(args.run_id)
            path = REPO_ROOT / (record.get('log_file') or f'studio/backend/workspace/runs/{args.run_id}/launch.log')
            if path.is_file():
                with path.open('rb') as handle:
                    handle.seek(offset)
                    content = handle.read()
                    offset = handle.tell()
                sys.stdout.buffer.write(content); sys.stdout.flush()
            if not args.follow or record['status'] in TERMINAL: break
            time.sleep(0.5)
    elif args.action == 'result':
        if record['status'] not in TERMINAL:
            raise ValueError('Wait for completion or cancel before exporting results.')
        output = args.output or Path(f'legoizer-result-{args.run_id}.zip')
        with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as target:
            target.writestr('run.json', json.dumps(record, indent=2))
            for key in ('model_yaml', 'exp_yaml', 'prepared_data', 'prepared_embed'):
                relative = record['config'].get(key)
                path = (REPO_ROOT / relative).resolve() if relative else None
                if path and path.is_relative_to(REPO_ROOT) and path.is_file():
                    target.write(path, f'config/{path.name}')
            for key in ('log_file', 'result_file'):
                relative = record.get(key)
                path = (REPO_ROOT / relative).resolve() if relative else None
                if path and path.is_relative_to(REPO_ROOT) and path.is_file(): target.write(path, path.name)
        print(output.resolve())
    return 0


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (ValueError, OSError, KeyError, RuntimeError, zipfile.BadZipFile) as exc:
        print(f'Legoizer: {exc}', file=sys.stderr)
        raise SystemExit(1)
