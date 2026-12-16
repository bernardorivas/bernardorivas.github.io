"""Start the downloaded DSGRN Studio on this computer for a single researcher."""

import os
import shutil
import subprocess
import sys
from hashlib import sha256
from pathlib import Path


def main():
    if os.name != "posix" or sys.version_info[:2] != (3, 12):
        sys.exit("Use Python 3.12 on macOS, Linux or WSL. See INSTALL.md.")
    os.chdir(Path(__file__).resolve().parent)
    os.umask(0o077)
    if not shutil.which("dot"):
        sys.exit("Install Graphviz so the dot command is available. See INSTALL.md.")
    if not Path("dist/index.html").is_file():
        sys.exit("Extract the entire DSGRN-Studio folder before running start.py.")
    python = Path(".venv/bin/python")
    marker = Path(".venv/studio-lock.sha256")
    digest = sha256(Path("requirements.lock").read_bytes()).hexdigest()
    if not python.is_file() or not marker.is_file() or marker.read_text() != digest:
        if not shutil.which("git") or not shutil.which("c++"):
            sys.exit("Install Git and a C++ compiler. See INSTALL.md.")
        print("Installing Studio dependencies in .venv. The native build can take several minutes.", flush=True)
        os.environ.setdefault("CMAKE_BUILD_PARALLEL_LEVEL", "2")
        subprocess.run([sys.executable, "-I", "-m", "venv", ".venv"], check=True)
        pip = [python, "-I", "-m", "pip", "--disable-pip-version-check"]
        subprocess.run([*pip, "install", "-r", "requirements.lock"], check=True)
        subprocess.run([*pip, "check"], check=True)
        marker.write_text(digest)

    os.environ["STUDIO_DB"] = str(Path.cwd() / ".studio" / "runs.sqlite")
    print("Once startup completes, open http://127.0.0.1:3000/ in your browser. Press Ctrl+C to stop.", flush=True)
    os.execv(python, [python, "-I", "-m", "uvicorn", "api.main:app", "--app-dir", str(Path.cwd()),
                      "--host", "127.0.0.1", "--port", "3000", "--workers", "1", "--no-proxy-headers"])


if __name__ == "__main__":
    main()
