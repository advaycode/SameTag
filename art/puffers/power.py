"""Tell Windows this process is real work, not background upkeep, so it is not kept on the
low-power cores. Affects only the calling process; it changes no system setting."""
import ctypes
import sys


def full_speed():
    if sys.platform != "win32":
        return False

    class S(ctypes.Structure):
        _fields_ = [("Version", ctypes.c_ulong), ("ControlMask", ctypes.c_ulong), ("StateMask", ctypes.c_ulong)]

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.GetCurrentProcess.restype = ctypes.c_void_p
    k.SetProcessInformation.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_ulong]
    s = S(1, 1 | 4, 0)                      # execution speed and timer resolution: never throttle
    ok = k.SetProcessInformation(k.GetCurrentProcess(), 4, ctypes.byref(s), ctypes.sizeof(s))
    if not ok:
        s = S(1, 1, 0)
        ok = k.SetProcessInformation(k.GetCurrentProcess(), 4, ctypes.byref(s), ctypes.sizeof(s))
    return bool(ok)
