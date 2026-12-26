"""Ask Windows not to park this process on the low-power cores. Affects only the calling process,
no system setting is touched. (Same trick as art/puffers/power.py.)"""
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
    for mask in (1 | 4, 1):
        s = S(1, mask, 0)
        if k.SetProcessInformation(k.GetCurrentProcess(), 4, ctypes.byref(s), ctypes.sizeof(s)):
            return True
    return False
