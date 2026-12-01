"""Real local Git installation/update with Python/Node absent from PATH."""
import os
import shutil
import subprocess

from studio.backend.config import REPO_ROOT


def executable(path, text):
    path.write_text(text)
    path.chmod(0o755)


def test_install_bootstraps_python_updates_main_and_preserves_local_changes(tmp_path):
    tools = tmp_path / 'bin'; tools.mkdir()
    for command in ('bash', 'sh', 'uname', 'tar', 'git', 'sha256sum', 'cut', 'cat', 'mkdir', 'rm', 'dirname', 'chmod', 'cp', 'ln'):
        (tools / command).symlink_to(shutil.which(command))
    source = tmp_path / 'remote'; source.mkdir()
    (source / 'studio/backend/executor').mkdir(parents=True)
    (source / 'studio/scripts').mkdir()
    (source / 'studio/backend/executor/job.py').write_text('# fixture')
    (source / 'studio/scripts/doctor.py').write_text('# fixture')
    (source / '.gitignore').write_text('.venv/\n.tools/\n.legoizer-env\n.legoizer-frontend-revision\nstudio/frontend/dist/\n')
    (source / 'studio/frontend').mkdir()
    (source / 'studio/frontend/package.json').write_text('{}')
    (source / 'version.txt').write_text('initial')
    for name in ('requirements.txt', 'constraints-python311.txt', 'studio/backend/requirements.txt'):
        (source / name).write_text('# fixture dependencies\n')
    executable(source / 'studio/setup.sh', '''#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
echo "setup $*" >> "$TEST_LOG"
mkdir -p .venv/bin
ln -s "$TEST_PYTHON" .venv/bin/python
''')
    def git(*args):
        return subprocess.run(['git', '-C', str(source), *args], check=True, text=True, capture_output=True)
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test')
    git('add', '.'); git('commit', '-m', 'initial')
    fake_python = tmp_path / 'managed-python'
    executable(fake_python, '#!/bin/bash\necho "python $*" >> "$TEST_LOG"\n')
    installer = tmp_path / 'uv-installer.sh'
    installer.write_text('''#!/bin/bash
set -eu
cat > "$UV_INSTALL_DIR/uv" <<'UV'
#!/bin/bash
echo "uv $*" >> "$TEST_LOG"
if [[ "$1 $2" == 'python find' ]]; then echo "$TEST_PYTHON"; fi
UV
chmod +x "$UV_INSTALL_DIR/uv"
''')
    executable(tools / 'curl', '''#!/bin/bash
set -eu
output=''
while [[ $# -gt 0 ]]; do
 case "$1" in --output|-o) output="$2"; shift 2 ;; *) url="$1"; shift ;; esac
done
case "$url" in
 https://astral.sh/uv/install.sh) cp "$TEST_INSTALLER" "$output" ;;
 *) echo "Unexpected download: $url" >&2; exit 8 ;;
esac
''')
    project = tmp_path / 'new project'
    log = tmp_path / 'calls.log'
    # Rewrite only this subprocess's Git transport to a local fixture; no network.
    env = dict(os.environ, PATH=str(tools), TEST_PYTHON=str(fake_python), TEST_LOG=str(log), TEST_INSTALLER=str(installer),
               GIT_CONFIG_COUNT='1', GIT_CONFIG_KEY_0=f'url.{source}.insteadOf', GIT_CONFIG_VALUE_0='https://github.com/zhhaon/Legoizer.git')
    env.pop('STUDIO_BOOTSTRAP_PYTHON', None)
    command = ['/bin/bash', str(REPO_ROOT / 'studio/scripts/launch.sh'), 'install', '--project', str(project), '--torch', 'cpu']
    first = subprocess.run(command, env=env, text=True, capture_output=True)
    assert first.returncode == 0, first.stderr
    assert 'uv python install 3.11' in log.read_text()
    assert '--profile training' in log.read_text()
    (source / 'version.txt').write_text('updated')
    git('add', '.'); git('commit', '-m', 'update main')
    second = subprocess.run(command, env=env, text=True, capture_output=True)
    assert second.returncode == 0, second.stderr
    assert 'Reusing matching' in second.stdout
    assert (project / 'version.txt').read_text() == 'updated'
    assert log.read_text().count('setup ') == 1
    # Existing frontend output must be rebuilt after a source update, even when
    # Python dependency inputs have not changed.
    executable(tools / 'node', '#!/bin/bash\nexit 0\n')
    executable(tools / 'npm', '#!/bin/bash\necho "npm $*" >> "$TEST_LOG"\nmkdir -p dist\necho built > dist/index.html\n')
    (project / 'studio/frontend/dist').mkdir()
    (project / 'studio/frontend/dist/index.html').write_text('old build')
    (project / '.legoizer-frontend-revision').write_text('old revision')
    studio = subprocess.run(command + ['--profile', 'studio'], env=env, text=True, capture_output=True)
    assert studio.returncode == 0, studio.stderr
    assert 'npm run build' in log.read_text()
    assert (project / 'studio/frontend/dist/index.html').read_text().strip() == 'built'
    assert (project / '.legoizer-frontend-revision').read_text().strip() == git('rev-parse', 'HEAD').stdout.strip()
    (project / 'version.txt').write_text('local work')
    conflict = subprocess.run(command, env=env, text=True, capture_output=True)
    assert conflict.returncode != 0
    assert 'Local tracked files have changes' in conflict.stderr
    assert (project / 'version.txt').read_text() == 'local work'


def test_update_refuses_a_live_training_worker(tmp_path):
    import json
    from pathlib import Path
    import sys
    project = tmp_path / 'project'; project.mkdir()
    subprocess.run(['git', '-C', str(project), 'init', '-b', 'main'], check=True, capture_output=True)
    (project / '.venv/bin').mkdir(parents=True)
    (project / '.venv/bin/python').symlink_to(sys.executable)
    runs = project / 'studio/backend/workspace/runs'; runs.mkdir(parents=True)
    record = {'run_id': 'a' * 12, 'status': 'running', 'config': {
        'worker_pid': os.getpid(), 'worker_start': Path(f'/proc/{os.getpid()}/stat').read_text().split()[21]}}
    (runs / ('a' * 12 + '.json')).write_text(json.dumps(record))
    result = subprocess.run(['/bin/bash', str(REPO_ROOT / 'studio/scripts/launch.sh'), 'install', '--project', str(project)], text=True, capture_output=True)
    assert result.returncode != 0
    assert 'Active task' in result.stderr
