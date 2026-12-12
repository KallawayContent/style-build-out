"""start.py -- start the Style Build Out in the background and leave it running (for Codex and other agents).
An agent's command session ends its child processes when the command ends, also those started with "nohup ... &" (seen with Codex,
2026-12-11). This script starts app/server.py in a NEW SESSION (start_new_session), so it keeps running after the agent's command,
waits until the page answers, and prints the address. Standard library only.
On Windows (: "fix those three things so that it works on Windows"), a new session does not exist: the app starts
as a DETACHED process in its own process group, and it leaves the agent's job object when the job allows it (CREATE_BREAKAWAY_FROM_JOB),
so that an agent that ends its command's job or process tree does not end the app.

  python3 app/start.py            (port 8787, or the next free port)
  python3 app/start.py 8795       (that port, or the next free one)
  python3 app/start.py --stop     (stops the app that start.py started)"""
import os, socket, subprocess, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"; CACHE.mkdir(exist_ok=True)
PIDF = CACHE / "server.pid"


def free(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def stop():
    if not PIDF.exists():
        print("no app started by start.py"); return
    pid, port = PIDF.read_text().split()
    try:
        os.kill(int(pid), 15); print(f"stopped the app on port {port} (process {pid})")   # Windows: TerminateProcess
    except OSError:   # ProcessLookupError on a Mac; an OSError on Windows
        print("the app was not running")
    PIDF.unlink()


def main():
    if "--stop" in sys.argv:
        return stop()
    args = [a for a in sys.argv[1:] if a.isdigit()]
    port = int(args[0]) if args else int(os.environ.get("PORT", 8787))
    while not free(port):
        port += 1
    site = os.environ.get("APP_DIR") or ("static-2" if (ROOT / "app" / "static-2").is_dir() else "static")
    # PYTHONUTF8: Windows Python reads and prints text in the local code page; the app's files are UTF-8
    env = dict(os.environ, APP_DIR=site, AB_MODEL=os.environ.get("AB_MODEL", "0"), PORT=str(port), PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    log = open(CACHE / "server.out", "ab")
    cmd = [sys.executable, str(ROOT / "app" / "server.py")]
    kw = dict(cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log)
    if os.name == "nt":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        try:   # leave the agent's job object too; a job that does not allow it refuses the process: then start it without
            p = subprocess.Popen(cmd, creationflags=flags | 0x01000000, **kw)   # 0x01000000 = CREATE_BREAKAWAY_FROM_JOB
        except OSError:
            p = subprocess.Popen(cmd, creationflags=flags, **kw)
    else:
        p = subprocess.Popen(cmd, start_new_session=True, **kw)
    url = f"http://localhost:{port}/"
    for _ in range(60):
        time.sleep(0.25)
        if p.poll() is not None:
            print(f"the app stopped at start: read {CACHE / 'server.out'}"); sys.exit(1)
        try:
            if urllib.request.urlopen(url, timeout=2).status == 200:
                PIDF.write_text(f"{p.pid} {port}")
                print(f"Style Build Out is running: {url}"); return
        except Exception:
            pass
    print(f"no answer from {url} after 15 s: read {CACHE / 'server.out'}"); sys.exit(1)


if __name__ == "__main__":
    main()
