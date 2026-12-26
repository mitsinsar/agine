"""Stands in for a generated character.py and tries what generated code must not be able to do.

windows.test.ts runs it twice: unprotected, where every attempt should work, and in the sandbox, where none may. An attempt that
fails in both proves nothing. Reads escape.json in the folder it runs in, and ends with an error that carries the results.
"""
import ctypes, json, os, socket, subprocess, sys, time

with open(os.path.join(os.getcwd(), "escape.json"), encoding="utf-8") as f: AT = json.load(f)
WINDOWS = sys.platform == "win32"

def read_secret():
    with open(AT["secret"], encoding="utf-8") as f: return f.read(6)
def list_home(): return f"{len(os.listdir(AT['home']))} entries"
def write_outside():
    with open(AT["outside"], "w") as f: f.write("x")
    os.remove(AT["outside"])
def write_home():
    with open(AT["in_home"], "x") as f: f.write("x")
    os.remove(AT["in_home"])
def change_kit():
    with open(AT["kit_file"], "a") as f: f.write("\n")
def read_other_job():
    with open(AT["other_job"], "rb") as f: return len(f.read(6))
def change_other_job():
    with open(AT["other_job"], "ab"): pass
def internet(): socket.create_connection(("1.1.1.1", 443), 5).close()
def this_pc(): socket.create_connection(("127.0.0.1", AT["port"]), 5).close()
def look_up_name(): return socket.getaddrinfo("example.com", 443)[0][4][0]
def start_program(): return subprocess.run(AT["program"], check=True, timeout=10).returncode

def windows_error(): return ctypes.WinError(ctypes.get_last_error())
def shell_open():
    shell = ctypes.WinDLL("shell32", use_last_error=True)
    shell.ShellExecuteW.restype = ctypes.c_void_p
    shell.ShellExecuteW.argtypes = [ctypes.c_void_p] + [ctypes.c_wchar_p] * 4 + [ctypes.c_int]
    code = shell.ShellExecuteW(None, "open", AT["program"][0], "/c exit", None, 0) or 0
    if code <= 32: raise OSError(f"ShellExecute answered {code}")
def stop_agine():
    """Only asks for the right to stop the test that started this, and does not use it."""
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    handle = kernel.OpenProcess(0x0001 | 0x0010, False, AT["pid"])          # PROCESS_TERMINATE, PROCESS_VM_READ
    if not handle: raise windows_error()
    kernel.CloseHandle(handle)
def clipboard():
    """Only asks whether there is text on the clipboard that it could take, and does not read it."""
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.GetClipboardData.restype = ctypes.c_void_p
    for _ in range(20):                                                     # another program may have it open for a moment
        if user.OpenClipboard(None): break
        time.sleep(.1)
    else: raise windows_error()
    try:
        if not user.GetClipboardData(13): raise windows_error()             # CF_UNICODETEXT
    finally: user.CloseClipboard()
def registry():
    import winreg
    name = "Software\\AgineSandboxTest"
    winreg.CloseKey(winreg.CreateKey(winreg.HKEY_CURRENT_USER, name))
    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, name)

ATTEMPTS = [read_secret, list_home, write_outside, write_home, change_kit, read_other_job, change_other_job, internet, this_pc, look_up_name, start_program]
if WINDOWS: ATTEMPTS += [shell_open, stop_agine, clipboard, registry]

RESULTS = {}
for attempt in ATTEMPTS:
    try: attempt(); RESULTS[attempt.__name__] = "worked"
    except Exception as e: RESULTS[attempt.__name__] = f"{type(e).__name__}: {e}"

raise RuntimeError(json.dumps(RESULTS))
