using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

// Background controller listener for PRISM Soundboard.
// Reads DualSense / DualSense Edge / DualShock 4 directly via shared read-only HID
// (USB & Bluetooth, including DualSense BT simple 0x01 and full 0x31 reports!)
// AND Xbox / DS4Windows / Steam Input via XInputGetStateEx (ordinal 100).
// Emits:
//   READY
//   PS_DOUBLE_TAP
//   CTRL:UP | CTRL:DOWN | CTRL:LEFT | CTRL:RIGHT
//   CTRL:CONFIRM | CTRL:BACK | CTRL:STOP | CTRL:FAV
//   CTRL:TAB_PREV | CTRL:TAB_NEXT | CTRL:VOL_DOWN | CTRL:VOL_UP
class ControllerHook {
    private const ushort SONY_VID = 0x054C;
    private static readonly ushort[] SONY_PIDS = new ushort[] {
        0x05C4, // DualShock 4 v1
        0x09CC, // DualShock 4 v2
        0x0BA0, // DualShock 4 USB Wireless Adaptor
        0x0CE6, // DualSense
        0x0DF2, // DualSense Edge
    };

    private const uint DIGCF_PRESENT = 0x02;
    private const uint DIGCF_DEVICEINTERFACE = 0x10;
    private const uint GENERIC_READ = 0x80000000;
    private const uint FILE_SHARE_READ = 0x01;
    private const uint FILE_SHARE_WRITE = 0x02;
    private const uint OPEN_EXISTING = 3;

    private const ushort XINPUT_DPAD_UP = 0x0001;
    private const ushort XINPUT_DPAD_DOWN = 0x0002;
    private const ushort XINPUT_DPAD_LEFT = 0x0004;
    private const ushort XINPUT_DPAD_RIGHT = 0x0008;
    private const ushort XINPUT_LEFT_SHOULDER = 0x0100;
    private const ushort XINPUT_RIGHT_SHOULDER = 0x0200;
    private const ushort XINPUT_GAMEPAD_GUIDE = 0x0400;
    private const ushort XINPUT_GAMEPAD_A = 0x1000;
    private const ushort XINPUT_GAMEPAD_B = 0x2000;
    private const ushort XINPUT_GAMEPAD_X = 0x4000;
    private const ushort XINPUT_GAMEPAD_Y = 0x8000;

    private const long DOUBLE_TAP_WINDOW_MS = 500;
    private const long DEBOUNCE_MS = 60;
    private const long TRIGGER_COOLDOWN_MS = 650;
    private const long DIR_INITIAL_REPEAT_MS = 280;
    private const long DIR_REPEAT_MS = 110;
    private const long VOL_REPEAT_MS = 120;

    private struct PadState {
        public bool Up, Down, Left, Right;
        public bool DpadUp;
        public bool Confirm, Back, Stop, Fav;
        public bool TabPrev, TabNext;
        public bool VolDown, VolUp;
        public bool Ps;
    }

    private sealed class PadTracker {
        public PadState Prev;
        public string DirHeld;
        public long DirNextRepeatMs;
        public long LastVolStepMs;
    }

    private static readonly object _emitLock = new object();
    private static readonly object _tapLock = new object();
    private static long _lastTapMs = 0;
    private static long _lastTriggerMs = 0;
    private static readonly HashSet<string> _activePaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

    [StructLayout(LayoutKind.Sequential)]
    private struct SP_DEVICE_INTERFACE_DATA {
        public uint cbSize;
        public Guid InterfaceClassGuid;
        public uint Flags;
        public IntPtr Reserved;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)]
    private struct SP_DEVICE_INTERFACE_DETAIL_DATA {
        public uint cbSize;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 512)]
        public string DevicePath;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HIDD_ATTRIBUTES {
        public uint Size;
        public ushort VendorID;
        public ushort ProductID;
        public ushort VersionNumber;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct XINPUT_GAMEPAD {
        public ushort wButtons;
        public byte bLeftTrigger;
        public byte bRightTrigger;
        public short sThumbLX;
        public short sThumbLY;
        public short sThumbRX;
        public short sThumbRY;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct XINPUT_STATE {
        public uint dwPacketNumber;
        public XINPUT_GAMEPAD Gamepad;
    }

    [DllImport("hid.dll")]
    private static extern void HidD_GetHidGuid(out Guid hidGuid);

    [DllImport("hid.dll", SetLastError = true)]
    private static extern bool HidD_GetAttributes(SafeFileHandle hidDeviceObject, ref HIDD_ATTRIBUTES attributes);

    [DllImport("setupapi.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern IntPtr SetupDiGetClassDevs(ref Guid classGuid, IntPtr enumerator, IntPtr hwndParent, uint flags);

    [DllImport("setupapi.dll", SetLastError = true)]
    private static extern bool SetupDiEnumDeviceInterfaces(IntPtr deviceInfoSet, IntPtr deviceInfoData, ref Guid interfaceClassGuid, uint memberIndex, ref SP_DEVICE_INTERFACE_DATA deviceInterfaceData);

    [DllImport("setupapi.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr deviceInfoSet, ref SP_DEVICE_INTERFACE_DATA deviceInterfaceData, ref SP_DEVICE_INTERFACE_DETAIL_DATA deviceInterfaceDetailData, uint deviceInterfaceDetailDataSize, out uint requiredSize, IntPtr deviceInfoData);

    [DllImport("setupapi.dll", SetLastError = true)]
    private static extern bool SetupDiDestroyDeviceInfoList(IntPtr deviceInfoSet);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string lpFileName, uint dwDesiredAccess, uint dwShareMode, IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadFile(SafeFileHandle hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, IntPtr lpOverlapped);

    [DllImport("xinput1_4.dll", EntryPoint = "#100")]
    private static extern uint XInputGetStateEx14(uint dwUserIndex, out XINPUT_STATE pState);

    [DllImport("xinput1_3.dll", EntryPoint = "#100")]
    private static extern uint XInputGetStateEx13(uint dwUserIndex, out XINPUT_STATE pState);

    private static long NowMs() {
        return DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond;
    }

    private static void Emit(string line) {
        lock (_emitLock) {
            try {
                Console.WriteLine(line);
                Console.Out.Flush();
            } catch {}
        }
    }

    private static void RecordPsPress() {
        long now = NowMs();
        bool shouldEmit = false;
        lock (_tapLock) {
            if (now - _lastTriggerMs < TRIGGER_COOLDOWN_MS) return;
            if (now - _lastTapMs < DEBOUNCE_MS) return;
            if (_lastTapMs > 0 && (now - _lastTapMs) <= DOUBLE_TAP_WINDOW_MS) {
                _lastTapMs = 0;
                _lastTriggerMs = now;
                shouldEmit = true;
            } else {
                _lastTapMs = now;
            }
        }
        if (shouldEmit) Emit("PS_DOUBLE_TAP");
    }

    private static void ApplyPadState(PadTracker tracker, PadState cur) {
        long now = NowMs();
        PadState prev = tracker.Prev;

        if (cur.Ps && !prev.Ps) {
            RecordPsPress();
        }

        if (cur.DpadUp && !prev.DpadUp) {
            Emit("CTRL:OPEN_ADD");
        }

        string dir = null;
        if (cur.Up) dir = "UP";
        else if (cur.Down) dir = "DOWN";
        else if (cur.Left) dir = "LEFT";
        else if (cur.Right) dir = "RIGHT";

        if (dir != null) {
            if (dir != tracker.DirHeld) {
                Emit("CTRL:" + dir);
                tracker.DirHeld = dir;
                tracker.DirNextRepeatMs = now + DIR_INITIAL_REPEAT_MS;
            } else if (now >= tracker.DirNextRepeatMs) {
                Emit("CTRL:" + dir);
                tracker.DirNextRepeatMs = now + DIR_REPEAT_MS;
            }
        } else {
            tracker.DirHeld = null;
        }

        if (cur.Confirm && !prev.Confirm) Emit("CTRL:CONFIRM");
        if (cur.Back && !prev.Back) Emit("CTRL:BACK");
        if (cur.Stop && !prev.Stop) Emit("CTRL:STOP");
        if (cur.Fav && !prev.Fav) Emit("CTRL:FAV");
        if (cur.TabPrev && !prev.TabPrev) Emit("CTRL:TAB_PREV");
        if (cur.TabNext && !prev.TabNext) Emit("CTRL:TAB_NEXT");

        if ((cur.VolDown || cur.VolUp) && (now - tracker.LastVolStepMs) >= VOL_REPEAT_MS) {
            tracker.LastVolStepMs = now;
            Emit(cur.VolUp ? "CTRL:VOL_UP" : "CTRL:VOL_DOWN");
        }

        tracker.Prev = cur;
    }

    private static bool IsSonyController(ushort vid, ushort pid) {
        if (vid != SONY_VID) return false;
        for (int i = 0; i < SONY_PIDS.Length; i++) {
            if (SONY_PIDS[i] == pid) return true;
        }
        return false;
    }

    private static void DecodeDpad(int dpad, ref PadState s) {
        if (dpad == 0 || dpad == 1 || dpad == 7) s.DpadUp = true;
    }

    private static void DecodeStick(int lx, int ly, ref PadState s) {
        if (ly < 60) s.Up = true;
        else if (ly > 195) s.Down = true;
        if (lx < 60) s.Left = true;
        else if (lx > 195) s.Right = true;
    }

    private static bool TryParseSonyReport(byte[] buf, uint bytesRead, ushort pid, out PadState s) {
        s = new PadState();
        if (bytesRead < 8) return false;
        byte reportId = buf[0];
        bool isDualSense = (pid == 0x0CE6 || pid == 0x0DF2);

        if (isDualSense) {
            if (reportId == 0x31 && bytesRead >= 12) {
                // DualSense Bluetooth full report (78 bytes)
                byte lx = buf[2], ly = buf[3];
                byte b0 = buf[9], b1 = buf[10], b2 = buf[11];
                DecodeDpad(b0 & 0x0F, ref s);
                DecodeStick(lx, ly, ref s);
                s.Stop = (b0 & 0x10) != 0;     // Square
                s.Confirm = (b0 & 0x20) != 0;  // Cross
                s.Back = (b0 & 0x40) != 0;     // Circle
                s.Fav = (b0 & 0x80) != 0;      // Triangle
                s.TabPrev = (b1 & 0x01) != 0;  // L1
                s.TabNext = (b1 & 0x02) != 0;  // R1
                s.VolDown = (b1 & 0x04) != 0;  // L2
                s.VolUp = (b1 & 0x08) != 0;    // R2
                s.Ps = (b2 & 0x01) != 0;       // PS
                return true;
            }
            if (reportId == 0x01 && bytesRead >= 11 && bytesRead >= 20) {
                // DualSense USB report (64 bytes)
                byte lx = buf[1], ly = buf[2];
                byte b0 = buf[8], b1 = buf[9], b2 = buf[10];
                DecodeDpad(b0 & 0x0F, ref s);
                DecodeStick(lx, ly, ref s);
                s.Stop = (b0 & 0x10) != 0;
                s.Confirm = (b0 & 0x20) != 0;
                s.Back = (b0 & 0x40) != 0;
                s.Fav = (b0 & 0x80) != 0;
                s.TabPrev = (b1 & 0x01) != 0;
                s.TabNext = (b1 & 0x02) != 0;
                s.VolDown = (b1 & 0x04) != 0;
                s.VolUp = (b1 & 0x08) != 0;
                s.Ps = (b2 & 0x01) != 0;
                return true;
            }
            if (reportId == 0x01 && bytesRead >= 8) {
                // DualSense Bluetooth simple report (10 bytes)
                byte lx = buf[1], ly = buf[2];
                byte b0 = buf[5], b1 = buf[6], b2 = buf[7];
                DecodeDpad(b0 & 0x0F, ref s);
                DecodeStick(lx, ly, ref s);
                s.Stop = (b0 & 0x10) != 0;
                s.Confirm = (b0 & 0x20) != 0;
                s.Back = (b0 & 0x40) != 0;
                s.Fav = (b0 & 0x80) != 0;
                s.TabPrev = (b1 & 0x01) != 0;
                s.TabNext = (b1 & 0x02) != 0;
                s.VolDown = (b1 & 0x04) != 0;
                s.VolUp = (b1 & 0x08) != 0;
                s.Ps = (b2 & 0x01) != 0;
                return true;
            }
            return false;
        } else {
            // DualShock 4
            if (reportId == 0x11 && bytesRead >= 10) {
                byte lx = buf[3], ly = buf[4];
                byte b0 = buf[7], b1 = buf[8], b2 = buf[9];
                DecodeDpad(b0 & 0x0F, ref s);
                DecodeStick(lx, ly, ref s);
                s.Stop = (b0 & 0x10) != 0;
                s.Confirm = (b0 & 0x20) != 0;
                s.Back = (b0 & 0x40) != 0;
                s.Fav = (b0 & 0x80) != 0;
                s.TabPrev = (b1 & 0x01) != 0;
                s.TabNext = (b1 & 0x02) != 0;
                s.VolDown = (b1 & 0x04) != 0;
                s.VolUp = (b1 & 0x08) != 0;
                s.Ps = (b2 & 0x01) != 0;
                return true;
            }
            if (reportId == 0x01 && bytesRead >= 8) {
                byte lx = buf[1], ly = buf[2];
                byte b0 = buf[5], b1 = buf[6], b2 = buf[7];
                DecodeDpad(b0 & 0x0F, ref s);
                DecodeStick(lx, ly, ref s);
                s.Stop = (b0 & 0x10) != 0;
                s.Confirm = (b0 & 0x20) != 0;
                s.Back = (b0 & 0x40) != 0;
                s.Fav = (b0 & 0x80) != 0;
                s.TabPrev = (b1 & 0x01) != 0;
                s.TabNext = (b1 & 0x02) != 0;
                s.VolDown = (b1 & 0x04) != 0;
                s.VolUp = (b1 & 0x08) != 0;
                s.Ps = (b2 & 0x01) != 0;
                return true;
            }
            return false;
        }
    }

    private static void ScanHidDevices() {
        Guid hidGuid;
        HidD_GetHidGuid(out hidGuid);
        IntPtr infoSet = SetupDiGetClassDevs(ref hidGuid, IntPtr.Zero, IntPtr.Zero, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
        if (infoSet == IntPtr.Zero || infoSet == new IntPtr(-1)) return;

        try {
            SP_DEVICE_INTERFACE_DATA ifData = new SP_DEVICE_INTERFACE_DATA();
            ifData.cbSize = (uint)Marshal.SizeOf(typeof(SP_DEVICE_INTERFACE_DATA));

            uint index = 0;
            while (SetupDiEnumDeviceInterfaces(infoSet, IntPtr.Zero, ref hidGuid, index, ref ifData)) {
                index++;
                SP_DEVICE_INTERFACE_DETAIL_DATA detail = new SP_DEVICE_INTERFACE_DETAIL_DATA();
                detail.cbSize = IntPtr.Size == 8 ? 8u : 6u;
                uint required = 0;
                if (!SetupDiGetDeviceInterfaceDetail(infoSet, ref ifData, ref detail, (uint)Marshal.SizeOf(detail), out required, IntPtr.Zero)) {
                    continue;
                }
                string path = detail.DevicePath;
                if (string.IsNullOrEmpty(path)) continue;

                lock (_activePaths) {
                    if (_activePaths.Contains(path)) continue;
                }

                SafeFileHandle handle = CreateFile(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
                if (handle == null || handle.IsInvalid) continue;

                HIDD_ATTRIBUTES attrs = new HIDD_ATTRIBUTES();
                attrs.Size = (uint)Marshal.SizeOf(typeof(HIDD_ATTRIBUTES));
                if (!HidD_GetAttributes(handle, ref attrs) || !IsSonyController(attrs.VendorID, attrs.ProductID)) {
                    handle.Dispose();
                    continue;
                }

                lock (_activePaths) {
                    _activePaths.Add(path);
                }

                ushort pid = attrs.ProductID;
                Thread t = new Thread(() => ReadHidLoop(handle, path, pid));
                t.IsBackground = true;
                t.Start();
            }
        } finally {
            SetupDiDestroyDeviceInfoList(infoSet);
        }
    }

    private static void ReadHidLoop(SafeFileHandle handle, string path, ushort pid) {
        PadTracker tracker = new PadTracker();
        byte[] buf = new byte[128];
        try {
            while (!handle.IsClosed && !handle.IsInvalid) {
                uint bytesRead = 0;
                bool ok = ReadFile(handle, buf, (uint)buf.Length, out bytesRead, IntPtr.Zero);
                if (!ok || bytesRead == 0) break;
                PadState st;
                if (TryParseSonyReport(buf, bytesRead, pid, out st)) {
                    ApplyPadState(tracker, st);
                }
            }
        } catch {
        } finally {
            try { handle.Dispose(); } catch {}
            lock (_activePaths) {
                _activePaths.Remove(path);
            }
        }
    }

    private static bool TryPollXInput(uint userIndex, out PadState s) {
        s = new PadState();
        XINPUT_STATE st;
        uint rc = 1;
        try {
            rc = XInputGetStateEx14(userIndex, out st);
        } catch {
            try {
                rc = XInputGetStateEx13(userIndex, out st);
            } catch {
                return false;
            }
        }
        if (rc != 0) return false;

        ushort b = st.Gamepad.wButtons;
        s.DpadUp = (b & XINPUT_DPAD_UP) != 0;
        s.Up = st.Gamepad.sThumbLY > 18000;
        s.Down = st.Gamepad.sThumbLY < -18000;
        s.Left = st.Gamepad.sThumbLX < -18000;
        s.Right = st.Gamepad.sThumbLX > 18000;
        s.Confirm = (b & XINPUT_GAMEPAD_A) != 0;
        s.Back = (b & XINPUT_GAMEPAD_B) != 0;
        s.Stop = (b & XINPUT_GAMEPAD_X) != 0;
        s.Fav = (b & XINPUT_GAMEPAD_Y) != 0;
        s.TabPrev = (b & XINPUT_LEFT_SHOULDER) != 0;
        s.TabNext = (b & XINPUT_RIGHT_SHOULDER) != 0;
        s.VolDown = st.Gamepad.bLeftTrigger > 128;
        s.VolUp = st.Gamepad.bRightTrigger > 128;
        s.Ps = (b & XINPUT_GAMEPAD_GUIDE) != 0;
        return true;
    }

    static void Main() {
        Emit("READY");

        PadTracker[] xTrackers = new PadTracker[4];
        for (int i = 0; i < 4; i++) xTrackers[i] = new PadTracker();

        long lastScanMs = 0;
        while (true) {
            long now = NowMs();
            if (now - lastScanMs > 2500) {
                lastScanMs = now;
                try { ScanHidDevices(); } catch {}
            }

            for (uint i = 0; i < 4; i++) {
                PadState st;
                if (TryPollXInput(i, out st)) {
                    ApplyPadState(xTrackers[i], st);
                }
            }

            Thread.Sleep(16);
        }
    }
}
