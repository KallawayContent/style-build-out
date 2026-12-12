"""Windows: start the app the way an agent does, inside a job object that ends every process in it when it closes (an agent can
end its command this way), then close the job. The app must still answer. Run from the app folder with the Python to test."""
import ctypes, subprocess, sys, time, urllib.request
from ctypes import wintypes
from pathlib import Path

k32, nt = ctypes.WinDLL("kernel32", use_last_error=True), ctypes.WinDLL("ntdll")
k32.CreateJobObjectW.restype = wintypes.HANDLE
k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
k32.CloseHandle.argtypes = [wintypes.HANDLE]
nt.NtResumeProcess.argtypes = [wintypes.HANDLE]


class BASIC(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64), ("LimitFlags", wintypes.DWORD),
                ("MinimumWorkingSetSize", ctypes.c_size_t), ("MaximumWorkingSetSize", ctypes.c_size_t),
                ("ActiveProcessLimit", wintypes.DWORD), ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                ("SchedulingClass", wintypes.DWORD)]


class EXTENDED(ctypes.Structure):
    _fields_ = [("Basic", BASIC), ("Io", ctypes.c_ulonglong * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]


def answers(port):
    try:
        return urllib.request.urlopen(f"http://localhost:{port}/", timeout=5).status == 200
    except Exception:
        return False


job = k32.CreateJobObjectW(None, None)
info = EXTENDED(); info.Basic.LimitFlags = 0x2000 | 0x800   # KILL_ON_JOB_CLOSE | BREAKAWAY_OK
assert k32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)), ctypes.get_last_error()
p = subprocess.Popen([sys.executable, "app/start.py"], creationflags=0x4)   # CREATE_SUSPENDED: into the job before it runs
assert k32.AssignProcessToJobObject(job, int(p._handle)), ctypes.get_last_error()
nt.NtResumeProcess(int(p._handle))
code = p.wait(timeout=120)
pid, port = Path(".cache/server.pid").read_text().split()
print(f"start.py ended with {code}; the app is on port {port} (process {pid}); it answers: {answers(port)}")
k32.CloseHandle(job)   # the agent's command ends: every process still in the job ends now
time.sleep(3)
ok = answers(port)
print(("PASS" if ok else "FAIL") + f": after the job closed, the app answers: {ok}")
sys.exit(0 if ok else 1)
