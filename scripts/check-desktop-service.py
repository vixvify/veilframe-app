import json
import os
import socket
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import urlopen

executable = Path(sys.argv[1]).resolve(strict=True)
with socket.socket() as listener:
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]

with TemporaryDirectory(prefix="veilframe-check-") as folder:
    settings = {**os.environ, "TEMP": folder, "TMP": folder}
    with subprocess.Popen(
        [str(executable), "--port", str(port)], cwd=folder, env=settings,
        creationflags=subprocess.CREATE_NO_WINDOW,
    ) as service:
        try:
            deadline = monotonic() + 30
            while service.poll() is None and monotonic() < deadline:
                try:
                    with urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1) as response:
                        if json.load(response) == {"status": "ok"}:
                            break
                except URLError:
                    sleep(0.25)
            else:
                raise SystemExit("The packaged Veilframe service did not become healthy.")
        finally:
            service.terminate()
            service.wait(timeout=10)
