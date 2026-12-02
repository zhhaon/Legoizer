from studio.backend.executor.progress_log import ProgressLog


def test_progress_across_chunks_and_normal_logs():
    rows = []
    def emit(line, replace):
        if replace and rows:
            rows[-1] = line
        else:
            rows.append(line)
    log = ProgressLog(emit)
    for chunk in ["start\n\rItem Cach", "ing 10%\rItem Caching 20%", "\rItem Caching 100%\n", "\rTraining 10%\rTraining 50%, loss: 0.2\r", "Training 100%\nvalidation\npartial"]:
        log.feed(chunk)
    log.finish()
    assert rows == ["start", "Item Caching 100%", "Training 100%", "validation", "partial"]


def test_crlf_ansi_and_tqdm_clear():
    events = []
    log = ProgressLog(lambda line, replace: events.append((line, replace)))
    log.feed("hello\r\n\r\x1b[32m10%\x1b[0m\r100%\r     \r\nnext\n")
    log.finish()
    assert events == [("hello", False), ("10%", False), ("100%", True), ("next", False)]


def test_polling_resends_mutable_tail(monkeypatch):
    from studio.backend.executor import executor
    from studio.backend.schemas.runs import RunRecord
    record = RunRecord(run_id="progress-test", log_lines=["start", "10%"])
    monkeypatch.setitem(executor._RUNS, record.run_id, record)
    first = executor.logs_since(record.run_id, 0)
    executor._append_log(record, "20%", replace=True)
    update = executor.logs_since(record.run_id, first["next"])
    assert update["next"] == first["next"] == 2
    assert update["replace_from"] == 1
    assert update["lines"] == ["20%"]
    executor._append_log(record, "done")
    assert executor.logs_since(record.run_id, 2)["lines"] == ["20%", "done"]


def test_training_progress_enabled(naml_graph):
    from studio.backend.compiler.compiler import build_exp_config
    from studio.backend.schemas.graph import GraphJson
    assert build_exp_config(GraphJson.model_validate(naml_graph))["policy"]["disable_tqdm"] is False


def test_real_process_progress_arrives_before_exit():
    import sys
    import threading
    import time
    from studio.backend.executor import executor
    from studio.backend.schemas.runs import RunRecord
    record = RunRecord(run_id="process-progress-test")
    source = "import sys,time; print('start',flush=True); sys.stdout.write('\\rTraining 10%\\r'); sys.stdout.flush(); time.sleep(1); sys.stdout.write('Training 100%\\n'); sys.stdout.flush()"
    result = []
    worker = threading.Thread(target=lambda: result.append(executor._run_step(record, [sys.executable, "-u", "-c", source], {})))
    worker.start()
    try:
        deadline = time.monotonic() + 0.8
        while time.monotonic() < deadline and "Training 10%" not in record.log_lines:
            time.sleep(0.01)
        assert "Training 10%" in record.log_lines
        assert worker.is_alive()
    finally:
        worker.join(timeout=5)
    assert result == [0]
    assert record.log_lines[-2:] == ["start", "Training 100%"]


def test_log_file_replaces_progress_and_truncates_shorter_utf8_rows(tmp_path):
    from studio.backend.executor.progress_log import write_log_row
    path = tmp_path / 'stdout.log'
    write_log_row(path, 'start')
    write_log_row(path, '准备资源 ' + 'x' * 9000)
    write_log_row(path, '训练 10%', replace=True)
    write_log_row(path, '训练 100%', replace=True)
    write_log_row(path, 'validation')
    assert path.read_text() == 'start\n训练 100%\nvalidation\n'
    write_log_row(path, 'done', replace=True)
    assert path.read_text() == 'start\n训练 100%\ndone\n'


def test_file_replacement_handles_empty_and_unterminated_files(tmp_path):
    from studio.backend.executor.progress_log import write_log_row
    path = tmp_path / 'stdout.log'
    write_log_row(path, 'first', replace=True)
    assert path.read_text() == 'first\n'
    path.write_bytes(b'header\nunfinished')
    write_log_row(path, 'done', replace=True)
    assert path.read_text() == 'header\ndone\n'


def test_real_process_keeps_only_final_progress_in_file(tmp_path, monkeypatch):
    import sys
    from studio.backend.executor import executor
    from studio.backend.schemas.runs import RunRecord
    monkeypatch.setattr(executor, 'REPO_ROOT', tmp_path)
    record = RunRecord(run_id='disk-progress', log_file='stdout.log')
    source = "import sys; sys.stdout.write('start\\n\\rTraining 10%\\rTraining 100%\\nvalidation\\n'); sys.stdout.flush()"
    assert executor._run_step(record, [sys.executable, '-u', '-c', source], {}) == 0
    content = (tmp_path / 'stdout.log').read_text()
    assert content.endswith('start\nTraining 100%\nvalidation\n')
    assert '\nTraining 10%\n' not in content
    assert '\r' not in content and '\x1b' not in content


def test_terminal_follower_redraws_without_duplicate_newlines():
    from io import StringIO
    from studio.backend.executor.progress_log import LogFollower
    class Terminal(StringIO):
        def isatty(self): return True
    stream = Terminal()
    log = LogFollower(stream)
    log.update(['start', 'Training 10%'])
    log.update(['start', 'Training 20%'])
    before = stream.getvalue()
    log.update(['start', 'Training 20%'])
    assert stream.getvalue() == before
    log.update(['start', 'Training 100%', 'validation'])
    log.update(['start', 'Training 100%', 'validation'], finished=True)
    assert stream.getvalue() == 'start\nTraining 10%\r\x1b[2KTraining 20%\r\x1b[2KTraining 100%\nvalidation\n'


def test_redirected_follower_emits_completed_rows_only():
    from io import StringIO
    from studio.backend.executor.progress_log import LogFollower
    stream = StringIO(); log = LogFollower(stream)
    log.update(['start', '10%'])
    log.update(['start', '20%'])
    assert stream.getvalue() == 'start\n'
    log.update(['start', '100%', 'validation'])
    log.update(['start', '100%', 'validation'], finished=True)
    assert stream.getvalue() == 'start\n100%\nvalidation\n'


def test_follower_handles_record_trimming_and_interruption():
    from io import StringIO
    from studio.backend.executor.progress_log import LogFollower
    class Terminal(StringIO):
        def isatty(self): return True
    stream = Terminal(); log = LogFollower(stream)
    log.update(['old progress'])
    log.update(['new progress'], offset=2000)
    log.finish()
    assert stream.getvalue() == 'old progress\nnew progress\n'


def test_cli_follow_uses_log_rows_even_when_file_shrinks(monkeypatch):
    import sys
    from io import StringIO
    from studio.backend.executor import job
    states = iter([
        {'status': 'running', 'log_lines': ['start', 'long progress 10%']},
        {'status': 'running', 'log_lines': ['start', '20%']},
        {'status': 'completed', 'log_lines': ['start', '100%', 'done']},
    ])
    stream = StringIO()
    monkeypatch.setattr(job, 'read_record', lambda run_id: next(states))
    monkeypatch.setattr(job.time, 'sleep', lambda seconds: None)
    monkeypatch.setattr(sys, 'stdout', stream)
    monkeypatch.setattr(sys, 'argv', ['job', 'logs', 'a' * 12, '--follow'])
    assert job.main() == 0
    assert stream.getvalue() == 'start\n100%\ndone\n'


def test_live_progress_fits_narrow_terminal_with_cjk(monkeypatch):
    import os
    from io import StringIO
    from studio.backend.executor import progress_log
    class Terminal(StringIO):
        def isatty(self): return True
    monkeypatch.setattr(progress_log.shutil, 'get_terminal_size', lambda: os.terminal_size((10, 24)))
    stream = Terminal(); log = progress_log.LogFollower(stream)
    log.update(['训练进度 abcdefghijklmnopqrstuvwxyz'])
    assert stream.getvalue() == '训练进度 '
    log.update(['20%'])
    assert stream.getvalue().endswith('\r\x1b[2K20%')
    assert '\n' not in stream.getvalue()
