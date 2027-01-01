"""Run a desktop test on Windows without showing a window.

usage: python scripts/hidden-desktop.py <seconds> <command>
   as: python scripts/hidden-desktop.py 280 "node scripts/smoke.cjs"

The command runs on a separate, invisible Windows desktop with an empty home
folder and without the coding agents of this PC. Everything it starts ends with
it. The run stops at once if one of its windows appears on the normal desktop.
The output goes to artifacts/hidden-desktop/.
"""
import ctypes, os, re, sys, time
from ctypes import wintypes as w

if os.name != 'nt' or len(sys.argv) != 3: sys.exit(__doc__)
seconds, command = float(sys.argv[1]), sys.argv[2]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(errors='replace')
home = os.path.join(root, 'test-data', 'home')
log = os.path.join(root, 'artifacts', 'hidden-desktop', re.sub(r'[^a-z0-9]+', '-', command.lower()).strip('-')[:60] + '.log')
for folder in (os.path.join(home, 'AppData', 'Roaming'), os.path.join(home, 'AppData', 'Local'), os.path.dirname(log)): os.makedirs(folder, exist_ok=True)
AGENTS = re.compile(r'npm\\?$|\\\.local\\bin|codex|claude|cursor|copilot|kiro|opencode|antigravity|\\agy\\|grok|kimi', re.I)
# A console of Paddock names the folder of its account here. A test must never write into it.
for name in ('CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CODEX_SQLITE_HOME'): os.environ.pop(name, None)
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', os.path.join(os.environ['LOCALAPPDATA'], 'ms-playwright'))
os.environ.update(USERPROFILE=home, HOME=home, APPDATA=os.path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA=os.path.join(home, 'AppData', 'Local'),
                  PATH=os.pathsep.join(part for part in os.environ['PATH'].split(os.pathsep) if not AGENTS.search(part)))

class StartupInfo(ctypes.Structure):
    _fields_ = [('size', w.DWORD), ('reserved', w.LPWSTR), ('desktop', w.LPWSTR), ('title', w.LPWSTR), ('unused', w.DWORD * 8), ('show', w.WORD),
                ('more', w.WORD), ('data', ctypes.c_void_p), ('stdin', w.HANDLE), ('stdout', w.HANDLE), ('stderr', w.HANDLE)]
class ProcessInformation(ctypes.Structure):
    _fields_ = [('process', w.HANDLE), ('thread', w.HANDLE), ('processId', w.DWORD), ('threadId', w.DWORD)]
class JobLimits(ctypes.Structure):  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    _fields_ = [('times', ctypes.c_int64 * 2), ('flags', w.DWORD), ('sets', ctypes.c_size_t * 2), ('active', w.DWORD), ('affinity', ctypes.c_size_t),
                ('priority', w.DWORD), ('scheduling', w.DWORD), ('io', ctypes.c_uint64 * 6), ('memory', ctypes.c_size_t * 4)]
Window = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)

user32, kernel32 = ctypes.WinDLL('user32', use_last_error=True), ctypes.WinDLL('kernel32', use_last_error=True)
def declare(function, result, *arguments): function.restype, function.argtypes = result, arguments
declare(user32.CreateDesktopW, w.HANDLE, w.LPCWSTR, w.LPCWSTR, ctypes.c_void_p, w.DWORD, w.DWORD, ctypes.c_void_p)
declare(user32.CloseDesktop, w.BOOL, w.HANDLE)
declare(user32.EnumDesktopWindows, w.BOOL, w.HANDLE, Window, w.LPARAM)
declare(user32.GetWindowRect, w.BOOL, w.HWND, ctypes.POINTER(w.RECT))
declare(user32.GetClassNameW, ctypes.c_int, w.HWND, w.LPWSTR, ctypes.c_int)
declare(kernel32.CreateJobObjectW, w.HANDLE, ctypes.c_void_p, w.LPCWSTR)
declare(kernel32.SetInformationJobObject, w.BOOL, w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD)
declare(kernel32.AssignProcessToJobObject, w.BOOL, w.HANDLE, w.HANDLE)
declare(kernel32.IsProcessInJob, w.BOOL, w.HANDLE, w.HANDLE, ctypes.POINTER(w.BOOL))
declare(kernel32.TerminateJobObject, w.BOOL, w.HANDLE, w.UINT)
declare(kernel32.OpenProcess, w.HANDLE, w.DWORD, w.BOOL, w.DWORD)
declare(kernel32.CloseHandle, w.BOOL, w.HANDLE)
declare(kernel32.ResumeThread, w.DWORD, w.HANDLE)
declare(kernel32.WaitForSingleObject, w.DWORD, w.HANDLE, w.DWORD)
declare(kernel32.GetExitCodeProcess, w.BOOL, w.HANDLE, ctypes.POINTER(w.DWORD))
declare(kernel32.CreateProcessW, w.BOOL, w.LPCWSTR, w.LPWSTR, ctypes.c_void_p, ctypes.c_void_p, w.BOOL, w.DWORD, ctypes.c_void_p, w.LPCWSTR,
        ctypes.POINTER(StartupInfo), ctypes.POINTER(ProcessInformation))

def owners(desktop):
    found = set()
    def each(window, _):
        area = w.RECT(); user32.GetWindowRect(window, ctypes.byref(area))
        # A console program has a window of its own without any size. Nobody sees that one.
        if user32.IsWindowVisible(window) and area.right > area.left and area.bottom > area.top:
            owner = w.DWORD(); user32.GetWindowThreadProcessId(window, ctypes.byref(owner)); found.add(owner.value)
        return True
    user32.EnumDesktopWindows(desktop, Window(each), 0)
    return found
def terminals():
    # Windows opens one on the normal desktop, outside of this run, when a console program starts while its own console ends.
    found, kind = set(), ctypes.create_unicode_buffer(64)
    def each(window, _):
        user32.GetClassNameW(window, kind, 64)
        if kind.value == 'CASCADIA_HOSTING_WINDOW_CLASS': found.add(window)
        return True
    user32.EnumDesktopWindows(None, Window(each), 0)
    return found
def ours(process_id):
    handle = kernel32.OpenProcess(0x1000, False, process_id)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle: return False
    inside = w.BOOL(); kernel32.IsProcessInJob(handle, job, ctypes.byref(inside)); kernel32.CloseHandle(handle)
    return bool(inside.value)

name = f'paddock-check-{os.getpid()}'
desktop = user32.CreateDesktopW(name, None, None, 0, 0x10000000, None)  # GENERIC_ALL
if not desktop: sys.exit(f'Windows made no separate desktop: error {ctypes.get_last_error()}')
job, limits = kernel32.CreateJobObjectW(None, None), JobLimits(flags=0x2000)  # end every process with the job
if not kernel32.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)): sys.exit('The processes could not be grouped.')
start, started = StartupInfo(desktop='WinSta0\\' + name), ProcessInformation()
start.size = ctypes.sizeof(start)
line = ctypes.create_unicode_buffer(f'cmd.exe /d /s /c "{command} > "{log}" 2>&1"')
if not kernel32.CreateProcessW(None, line, None, None, False, 0x4 | 0x08000000, None, root, ctypes.byref(start), ctypes.byref(started)):  # suspended, no console window
    sys.exit(f'The command did not start: error {ctypes.get_last_error()}')
if not kernel32.AssignProcessToJobObject(job, started.process): kernel32.TerminateJobObject(job, 1); sys.exit('The processes could not be grouped.')
before = terminals()
kernel32.ResumeThread(started.thread)

began, result = time.time(), None
while result is None:
    if kernel32.WaitForSingleObject(started.process, 250) == 0:
        code = w.DWORD(); kernel32.GetExitCodeProcess(started.process, ctypes.byref(code)); result = code.value
    elif any(ours(owner) for owner in owners(None)): result = 'stopped, a window reached the normal desktop'
    elif time.time() - began > seconds: result = f'stopped after {seconds:.0f} seconds'
kernel32.TerminateJobObject(job, 1); time.sleep(1.5)
user32.CloseDesktop(desktop)
with open(log, encoding='utf-8', errors='replace') as file: tail = file.read().splitlines()[-6:]
print('\n'.join(tail))
if terminals() - before: print('Windows Terminal opened a window on the normal desktop. Close it if it belongs to this run.')
print(f'exit {result} in {time.time() - began:.0f} s, log: {os.path.relpath(log, root)}')
sys.exit(0 if result == 0 else 1)
