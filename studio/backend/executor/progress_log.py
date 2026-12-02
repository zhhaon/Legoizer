"""Turn carriage-return progress output into updates of the current log row."""
import re
import shutil
import unicodedata
_ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]")

class ProgressLog:
    def __init__(self, emit):
        self.emit = emit
        self.buffer = ""
        self.open_row = False

    def _publish(self):
        line = _ANSI.sub("", self.buffer).rstrip()
        self.buffer = ""
        # Preserve useful progress when tqdm clears a finished row with spaces.
        if line:
            self.emit(line, self.open_row)
            self.open_row = True

    def feed(self, text):
        for char in text:
            if char == "\r":
                self._publish()
            elif char == "\n":
                self._publish()
                self.open_row = False
            else:
                self.buffer += char

    def finish(self):
        self._publish()


def write_log_row(path, line: str, replace: bool = False) -> None:
    """Keep one UTF-8 file row per logical message, including live progress."""
    with path.open('r+b' if path.exists() else 'w+b') as handle:
        handle.seek(0, 2)
        end = handle.tell()
        if replace and end:
            # Find the beginning of the final row without reading the whole log.
            handle.seek(end - 1)
            if handle.read(1) == b'\n':
                end -= 1
            position, start = end, 0
            while position:
                size = min(position, 4096)
                position -= size
                handle.seek(position)
                chunk = handle.read(size)
                index = chunk.rfind(b'\n')
                if index >= 0:
                    start = position + index + 1
                    break
            handle.seek(start)
        handle.write((line.rstrip('\r\n') + '\n').encode('utf-8'))
        handle.truncate()


class LogFollower:
    """Render mutable record tails; byte offsets cannot follow overwritten rows."""
    def __init__(self, stream):
        self.stream = stream
        self.terminal = stream.isatty()
        self.cursor = 0
        self.pending = None

    def _display(self, line):
        # Keep the live row within one terminal line, including wide CJK text.
        limit = max(1, shutil.get_terminal_size().columns - 1)
        width, result = 0, []
        for char in line.expandtabs(4):
            size = 0 if unicodedata.combining(char) else (2 if unicodedata.east_asian_width(char) in ('W', 'F') else 1)
            if width + size > limit:
                break
            result.append(char)
            width += size
        return ''.join(result)

    def update(self, lines, offset=0, finished=False):
        if self.cursor < offset:
            if self.pending is not None:
                self.stream.write('\n')
            self.pending = None
            self.cursor = offset
        for index in range(max(0, self.cursor - offset), len(lines)):
            line = lines[index]
            last = index == len(lines) - 1 and not finished
            if last:
                display = self._display(line) if self.terminal else line
                if self.terminal and self.pending != display:
                    if self.pending is not None:
                        self.stream.write('\r\x1b[2K')
                    self.stream.write(display)
                    self.pending = display
                break
            if self.pending is not None:
                if line != self.pending:
                    self.stream.write('\r\x1b[2K' + line)
                self.stream.write('\n')
                self.pending = None
            else:
                self.stream.write(line + '\n')
            self.cursor = offset + index + 1
        self.stream.flush()

    def finish(self):
        if self.pending is not None:
            self.stream.write('\n')
            self.stream.flush()
            self.pending = None
