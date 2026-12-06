using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

// Native Windows WASAPI Dual-Stream Audio Capture Helper for Prism Soundboard
// Captures BOTH:
//   1) Desktop/Game System Audio Loopback (eRender + AUDCLNT_STREAMFLAGS_LOOPBACK)
//   2) Physical Hardware Microphone (eCapture, excluding virtual VB-CABLE/Voicemod)
// Resamples both to 48 kHz Stereo float, mixes at balanced gain with soft limiting,
// and streams constant-rate 48 kHz Stereo 16-bit signed PCM (s16le) to stdout.
// Zero external dependencies — pure Win32 Core Audio COM interop.

class WasapiCapture
{
    private const int TARGET_RATE = 48000;
    private const int TARGET_CHANNELS = 2;
    private const int TICK_MS = 10;
    private const int FRAMES_PER_TICK = TARGET_RATE / (1000 / TICK_MS); // 480 frames = 10ms
    private const int SAMPLES_PER_TICK = FRAMES_PER_TICK * TARGET_CHANNELS; // 960 floats
    private const int JITTER_PRIME_SAMPLES = SAMPLES_PER_TICK * 4; // 40ms jitter cushion

    [DllImport("winmm.dll")]
    private static extern uint timeBeginPeriod(uint uPeriod);

    [DllImport("winmm.dll")]
    private static extern uint timeEndPeriod(uint uPeriod);

    private static volatile bool _running = true;

    // Thread-safe jitter-buffered ring buffer for float stereo interleaved samples
    private class AudioRing
    {
        private readonly float[] _buf;
        private readonly object _lock = new object();
        private int _readPos = 0;
        private int _writePos = 0;
        private int _count = 0;
        private bool _primed = false;

        public AudioRing(int capacitySamples)
        {
            _buf = new float[capacitySamples];
        }

        public void Push(float[] samples, int count)
        {
            if (count <= 0) return;
            lock (_lock)
            {
                int cap = _buf.Length;
                if (count >= cap)
                {
                    Array.Copy(samples, count - cap, _buf, 0, cap);
                    _readPos = 0;
                    _writePos = 0;
                    _count = cap;
                    return;
                }
                int overflow = (_count + count) - cap;
                if (overflow > 0)
                {
                    _readPos = (_readPos + overflow) % cap;
                    _count -= overflow;
                }
                int first = Math.Min(count, cap - _writePos);
                Array.Copy(samples, 0, _buf, _writePos, first);
                if (first < count)
                {
                    Array.Copy(samples, first, _buf, 0, count - first);
                }
                _writePos = (_writePos + count) % cap;
                _count += count;
            }
        }

        public int Pop(float[] dst, int requested)
        {
            lock (_lock)
            {
                if (!_primed)
                {
                    if (_count < JITTER_PRIME_SAMPLES) return 0;
                    _primed = true;
                }
                if (_count < requested)
                {
                    // Underrun: drain remaining with smooth fade-out and re-prime 40ms
                    int avail = _count;
                    int cap = _buf.Length;
                    if (avail > 0)
                    {
                        int first = Math.Min(avail, cap - _readPos);
                        Array.Copy(_buf, _readPos, dst, 0, first);
                        if (first < avail)
                        {
                            Array.Copy(_buf, 0, dst, first, avail - first);
                        }
                        for (int i = 0; i < avail; i++)
                        {
                            float fade = 1.0f - ((float)i / avail);
                            dst[i] *= fade;
                        }
                    }
                    _readPos = _writePos;
                    _count = 0;
                    _primed = false;
                    return avail;
                }
                {
                    int cap = _buf.Length;
                    int first = Math.Min(requested, cap - _readPos);
                    Array.Copy(_buf, _readPos, dst, 0, first);
                    if (first < requested)
                    {
                        Array.Copy(_buf, 0, dst, first, requested - first);
                    }
                    _readPos = (_readPos + requested) % cap;
                    _count -= requested;
                    return requested;
                }
            }
        }

        public void Clear()
        {
            lock (_lock)
            {
                _readPos = 0;
                _writePos = 0;
                _count = 0;
                _primed = false;
            }
        }
    }

    // =========================================================================
    // Core Audio WASAPI COM Definitions
    // =========================================================================

    private enum EDataFlow
    {
        eRender = 0,
        eCapture = 1,
        eAll = 2
    }

    private enum ERole
    {
        eConsole = 0,
        eMultimedia = 1,
        eCommunications = 2
    }

    private const uint CLSCTX_ALL = 23;
    private const uint AUDCLNT_SHAREMODE_SHARED = 0;
    private const uint AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000;
    private const uint AUDCLNT_BUFFERFLAGS_SILENT = 0x2;
    private const uint DEVICE_STATE_ACTIVE = 0x00000001;
    private const uint STGM_READ = 0x00000000;

    private static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    private static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY
    {
        public Guid fmtid;
        public uint pid;
    }

    private static readonly PROPERTYKEY PKEY_Device_FriendlyName = new PROPERTYKEY
    {
        fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),
        pid = 14
    };

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPVARIANT
    {
        public ushort vt;
        public ushort wReserved1;
        public ushort wReserved2;
        public ushort wReserved3;
        public IntPtr p;
        public IntPtr p2;
    }

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PROPVARIANT pvar);

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct WAVEFORMATEX
    {
        public ushort wFormatTag;
        public ushort nChannels;
        public uint nSamplesPerSec;
        public uint nAvgBytesPerSec;
        public ushort nBlockAlign;
        public ushort wBitsPerSample;
        public ushort cbSize;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct WAVEFORMATEXTENSIBLE
    {
        public WAVEFORMATEX Format;
        public ushort wValidBitsPerSample;
        public uint dwChannelMask;
        public Guid SubFormat;
    }

    private static readonly Guid KSDATAFORMAT_SUBTYPE_IEEE_FLOAT = new Guid("00000003-0000-0010-8000-00aa00389b71");
    private static readonly Guid KSDATAFORMAT_SUBTYPE_PCM = new Guid("00000001-0000-0010-8000-00aa00389b71");

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumeratorComObject { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(EDataFlow dataFlow, uint dwStateMask, out IMMDeviceCollection ppDevices);
        int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice ppEndpoint);
        int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
        int RegisterEndpointNotificationCallback(IntPtr pClient);
        int UnregisterEndpointNotificationCallback(IntPtr pClient);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceCollection
    {
        int GetCount(out uint pcDevices);
        int Item(uint nDevice, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        int OpenPropertyStore(uint stgmAccess, out IPropertyStore ppProperties);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
        int GetState(out uint pdwState);
    }

    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT propvar);
        int Commit();
    }

    [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioClient
    {
        int Initialize(uint ShareMode, uint StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
        int GetBufferSize(out uint pNumBufferFrames);
        int GetStreamLatency(out long phnsLatency);
        int GetCurrentPadding(out uint pNumPaddingFrames);
        int IsFormatSupported(uint ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
        int GetMixFormat(out IntPtr ppDeviceFormat);
        int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
        int Start();
        int Stop();
        int Reset();
        int SetEventHandle(IntPtr eventHandle);
        int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
    }

    [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioCaptureClient
    {
        int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
        int ReleaseBuffer(uint NumFramesRead);
        int GetNextPacketSize(out uint pNumFramesInNextPacket);
    }

    private static string GetDeviceName(IMMDevice dev)
    {
        try
        {
            IPropertyStore store;
            if (dev.OpenPropertyStore(STGM_READ, out store) == 0 && store != null)
            {
                PROPERTYKEY key = PKEY_Device_FriendlyName;
                PROPVARIANT pv;
                if (store.GetValue(ref key, out pv) == 0)
                {
                    string name = (pv.vt == 31 && pv.p != IntPtr.Zero) ? Marshal.PtrToStringUni(pv.p) : "";
                    PropVariantClear(ref pv);
                    Marshal.ReleaseComObject(store);
                    return name ?? "";
                }
                Marshal.ReleaseComObject(store);
            }
        }
        catch { }
        return "";
    }

    private static bool IsVirtualDevice(string name)
    {
        string l = (name ?? "").ToLowerInvariant();
        return l.Contains("cable") || l.Contains("vb-audio") || l.Contains("voicemod") || l.Contains("stereo mix");
    }

    private static IMMDevice SelectBestDevice(IMMDeviceEnumerator enumerator, bool isLoopback)
    {
        EDataFlow flow = isLoopback ? EDataFlow.eRender : EDataFlow.eCapture;
        IMMDevice defDev = null;
        try
        {
            if (enumerator.GetDefaultAudioEndpoint(flow, ERole.eConsole, out defDev) == 0 && defDev != null)
            {
                string defName = GetDeviceName(defDev);
                if (!IsVirtualDevice(defName))
                {
                    return defDev;
                }
            }
        }
        catch { }

        // If default is a virtual cable, search active physical devices
        try
        {
            IMMDeviceCollection coll;
            if (enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, out coll) == 0 && coll != null)
            {
                uint count;
                coll.GetCount(out count);
                for (uint i = 0; i < count; i++)
                {
                    IMMDevice d;
                    if (coll.Item(i, out d) == 0 && d != null)
                    {
                        string name = GetDeviceName(d);
                        if (!IsVirtualDevice(name))
                        {
                            if (defDev != null) Marshal.ReleaseComObject(defDev);
                            Marshal.ReleaseComObject(coll);
                            return d;
                        }
                        Marshal.ReleaseComObject(d);
                    }
                }
                Marshal.ReleaseComObject(coll);
            }
        }
        catch { }

        return defDev;
    }

    private static void CaptureWorker(bool isLoopback, AudioRing ring)
    {
        string tag = isLoopback ? "SYS" : "MIC";
        float[] stereoBuf = new float[TARGET_RATE * 2]; // scratch buffer

        while (_running)
        {
            IMMDeviceEnumerator enumerator = null;
            IMMDevice device = null;
            IAudioClient audioClient = null;
            IAudioCaptureClient captureClient = null;
            IntPtr mixFormatPtr = IntPtr.Zero;

            try
            {
                enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
                device = SelectBestDevice(enumerator, isLoopback);
                if (device == null)
                {
                    Thread.Sleep(1500);
                    continue;
                }

                string devName = GetDeviceName(device);
                string devId = "";
                try { device.GetId(out devId); } catch { }

                object clientObj;
                Guid clientGuid = IID_IAudioClient;
                int hr = device.Activate(ref clientGuid, CLSCTX_ALL, IntPtr.Zero, out clientObj);
                if (hr != 0 || clientObj == null)
                {
                    Thread.Sleep(1500);
                    continue;
                }
                audioClient = (IAudioClient)clientObj;

                hr = audioClient.GetMixFormat(out mixFormatPtr);
                if (hr != 0 || mixFormatPtr == IntPtr.Zero)
                {
                    Thread.Sleep(1500);
                    continue;
                }

                WAVEFORMATEX wfx = (WAVEFORMATEX)Marshal.PtrToStructure(mixFormatPtr, typeof(WAVEFORMATEX));
                bool isFloat = false;
                if (wfx.wFormatTag == 3) // WAVE_FORMAT_IEEE_FLOAT
                {
                    isFloat = true;
                }
                else if (wfx.wFormatTag == 0xFFFE) // WAVE_FORMAT_EXTENSIBLE
                {
                    WAVEFORMATEXTENSIBLE wfxe = (WAVEFORMATEXTENSIBLE)Marshal.PtrToStructure(mixFormatPtr, typeof(WAVEFORMATEXTENSIBLE));
                    isFloat = wfxe.SubFormat == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
                }

                int srcRate = (int)wfx.nSamplesPerSec;
                int srcChannels = wfx.nChannels;
                int srcBits = wfx.wBitsPerSample;
                int blockAlign = wfx.nBlockAlign;

                uint flags = isLoopback ? AUDCLNT_STREAMFLAGS_LOOPBACK : 0;
                long bufferDuration = 1000000; // 100ms in 100ns units
                hr = audioClient.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, bufferDuration, 0, mixFormatPtr, IntPtr.Zero);
                if (hr != 0)
                {
                    Console.Error.WriteLine("[WasapiCapture][" + tag + "] Initialize failed hr=0x" + hr.ToString("X8"));
                    Thread.Sleep(1500);
                    continue;
                }

                object capObj;
                Guid capGuid = IID_IAudioCaptureClient;
                hr = audioClient.GetService(ref capGuid, out capObj);
                if (hr != 0 || capObj == null)
                {
                    Thread.Sleep(1500);
                    continue;
                }
                captureClient = (IAudioCaptureClient)capObj;

                hr = audioClient.Start();
                if (hr != 0)
                {
                    Thread.Sleep(1500);
                    continue;
                }

                Console.Error.WriteLine("[WasapiCapture][" + tag + "] Active: " + devName + " (" + srcRate + "Hz, " + srcChannels + "ch, " + (isFloat ? "float" : "pcm" + srcBits) + ")");

                byte[] rawBytes = new byte[65536];
                double resamplePos = 0.0;
                double step = (double)srcRate / TARGET_RATE;
                long lastDefaultCheck = Environment.TickCount;

                while (_running)
                {
                    uint packetFrames = 0;
                    hr = captureClient.GetNextPacketSize(out packetFrames);
                    if (hr != 0)
                    {
                        Console.Error.WriteLine("[WasapiCapture][" + tag + "] Device lost hr=0x" + hr.ToString("X8") + ", reconnecting...");
                        break;
                    }

                    if (packetFrames == 0)
                    {
                        // Every 3 seconds check if Windows default endpoint changed
                        long now = Environment.TickCount;
                        if (now - lastDefaultCheck > 3000)
                        {
                            lastDefaultCheck = now;
                            try
                            {
                                IMMDevice latest = SelectBestDevice(enumerator, isLoopback);
                                if (latest != null)
                                {
                                    string latestId = "";
                                    latest.GetId(out latestId);
                                    Marshal.ReleaseComObject(latest);
                                    if (!string.IsNullOrEmpty(latestId) && latestId != devId)
                                    {
                                        Console.Error.WriteLine("[WasapiCapture][" + tag + "] Default device changed, switching...");
                                        break;
                                    }
                                }
                            }
                            catch { }
                        }
                        Thread.Sleep(2);
                        continue;
                    }

                    while (packetFrames > 0 && _running)
                    {
                        IntPtr dataPtr;
                        uint numFrames;
                        uint bufFlags;
                        ulong devPos, qpcPos;
                        hr = captureClient.GetBuffer(out dataPtr, out numFrames, out bufFlags, out devPos, out qpcPos);
                        if (hr != 0) break;

                        try
                        {
                            if (numFrames > 0)
                            {
                                int byteCount = (int)(numFrames * blockAlign);
                                if (rawBytes.Length < byteCount) rawBytes = new byte[byteCount];

                                bool silent = (bufFlags & AUDCLNT_BUFFERFLAGS_SILENT) != 0 || dataPtr == IntPtr.Zero;
                                if (!silent)
                                {
                                    Marshal.Copy(dataPtr, rawBytes, 0, byteCount);
                                }

                                // Convert & resample to 48kHz stereo float
                                int outCount = 0;
                                if (srcRate == TARGET_RATE)
                                {
                                    int needed = (int)numFrames * 2;
                                    if (stereoBuf.Length < needed) stereoBuf = new float[needed];
                                    if (silent)
                                    {
                                        Array.Clear(stereoBuf, 0, needed);
                                    }
                                    else
                                    {
                                        for (int f = 0; f < numFrames; f++)
                                        {
                                            float l, r;
                                            ReadFrameStereo(rawBytes, f, blockAlign, srcChannels, srcBits, isFloat, out l, out r);
                                            stereoBuf[f * 2] = l;
                                            stereoBuf[f * 2 + 1] = r;
                                        }
                                    }
                                    outCount = needed;
                                }
                                else
                                {
                                    int maxOutFrames = (int)Math.Ceiling(numFrames / step) + 4;
                                    if (stereoBuf.Length < maxOutFrames * 2) stereoBuf = new float[maxOutFrames * 2];
                                    double pos = resamplePos;
                                    int outFrames = 0;
                                    while (pos < numFrames)
                                    {
                                        int idx0 = (int)pos;
                                        int idx1 = Math.Min(idx0 + 1, (int)numFrames - 1);
                                        float frac = (float)(pos - idx0);
                                        if (silent)
                                        {
                                            stereoBuf[outFrames * 2] = 0f;
                                            stereoBuf[outFrames * 2 + 1] = 0f;
                                        }
                                        else
                                        {
                                            float l0, r0, l1, r1;
                                            ReadFrameStereo(rawBytes, idx0, blockAlign, srcChannels, srcBits, isFloat, out l0, out r0);
                                            ReadFrameStereo(rawBytes, idx1, blockAlign, srcChannels, srcBits, isFloat, out l1, out r1);
                                            stereoBuf[outFrames * 2] = l0 + (l1 - l0) * frac;
                                            stereoBuf[outFrames * 2 + 1] = r0 + (r1 - r0) * frac;
                                        }
                                        outFrames++;
                                        pos += step;
                                    }
                                    resamplePos = pos - numFrames;
                                    outCount = outFrames * 2;
                                }

                                if (outCount > 0)
                                {
                                    ring.Push(stereoBuf, outCount);
                                }
                            }
                        }
                        finally
                        {
                            captureClient.ReleaseBuffer(numFrames);
                        }

                        hr = captureClient.GetNextPacketSize(out packetFrames);
                        if (hr != 0) break;
                    }
                }

                try { audioClient.Stop(); } catch { }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("[WasapiCapture][" + tag + "] Error: " + ex.Message);
                Thread.Sleep(1500);
            }
            finally
            {
                if (mixFormatPtr != IntPtr.Zero) Marshal.FreeCoTaskMem(mixFormatPtr);
                if (captureClient != null) Marshal.ReleaseComObject(captureClient);
                if (audioClient != null) Marshal.ReleaseComObject(audioClient);
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }
    }

    private static void ReadFrameStereo(byte[] data, int frameIndex, int blockAlign, int channels, int bits, bool isFloat, out float left, out float right)
    {
        int offset = frameIndex * blockAlign;
        int bytesPerSample = bits / 8;
        left = ReadSample(data, offset, bits, isFloat);
        if (channels >= 2)
        {
            right = ReadSample(data, offset + bytesPerSample, bits, isFloat);
        }
        else
        {
            right = left;
        }
    }

    private static float ReadSample(byte[] data, int offset, int bits, bool isFloat)
    {
        if (isFloat && bits == 32)
        {
            return BitConverter.ToSingle(data, offset);
        }
        if (bits == 16)
        {
            return BitConverter.ToInt16(data, offset) / 32768.0f;
        }
        if (bits == 24)
        {
            int s = data[offset] | (data[offset + 1] << 8) | ((sbyte)data[offset + 2] << 16);
            return s / 8388608.0f;
        }
        if (bits == 32)
        {
            return BitConverter.ToInt32(data, offset) / 2147483648.0f;
        }
        return 0f;
    }

    [STAThread]
    static int Main(string[] args)
    {
        try { timeBeginPeriod(1); } catch { }

        // Hold up to 160ms of stereo float per stream (bounded latency + 40ms jitter cushion)
        int ringCap = (TARGET_RATE * TARGET_CHANNELS * 160) / 1000;
        AudioRing sysRing = new AudioRing(ringCap);
        AudioRing micRing = new AudioRing(ringCap);

        Thread sysThread = new Thread(() => CaptureWorker(true, sysRing)) { IsBackground = true };
        Thread micThread = new Thread(() => CaptureWorker(false, micRing)) { IsBackground = true };
        sysThread.SetApartmentState(ApartmentState.MTA);
        micThread.SetApartmentState(ApartmentState.MTA);
        sysThread.Start();
        micThread.Start();

        Stream stdout = Console.OpenStandardOutput();
        int samplesPerTick = FRAMES_PER_TICK * TARGET_CHANNELS; // 960 floats = 10ms stereo
        float[] sysChunk = new float[samplesPerTick];
        float[] micChunk = new float[samplesPerTick];
        byte[] outBytes = new byte[samplesPerTick * 2]; // 16-bit PCM

        Stopwatch sw = Stopwatch.StartNew();
        long ticksEmitted = 0;

        try
        {
            while (_running)
            {
                long targetMs = (ticksEmitted + 1) * TICK_MS;
                long nowMs = sw.ElapsedMilliseconds;
                if (nowMs < targetMs)
                {
                    int sleepMs = (int)(targetMs - nowMs);
                    if (sleepMs > 1) Thread.Sleep(sleepMs - 1);
                    while (sw.ElapsedMilliseconds < targetMs) Thread.SpinWait(50);
                }

                // Catch up if scheduler delayed (cap at 5 ticks to avoid huge bursts)
                int ticksToEmit = (int)Math.Min(5, Math.Max(1, (sw.ElapsedMilliseconds - ticksEmitted * TICK_MS) / TICK_MS));

                for (int t = 0; t < ticksToEmit; t++)
                {
                    int sysGot = sysRing.Pop(sysChunk, samplesPerTick);
                    int micGot = micRing.Pop(micChunk, samplesPerTick);

                    for (int i = 0; i < samplesPerTick; i++)
                    {
                        float s = (i < sysGot) ? sysChunk[i] * 0.85f : 0f;
                        float m = (i < micGot) ? micChunk[i] * 0.90f : 0f;
                        float mixed = s + m;

                        // Soft clip limiter to prevent digital harshness when loud game + loud mic overlap
                        if (mixed > 1.0f) mixed = 1.0f;
                        else if (mixed < -1.0f) mixed = -1.0f;

                        short pcm = (short)(mixed < 0 ? mixed * 32768f : mixed * 32767f);
                        outBytes[i * 2] = (byte)(pcm & 0xFF);
                        outBytes[i * 2 + 1] = (byte)((pcm >> 8) & 0xFF);
                    }

                    stdout.Write(outBytes, 0, outBytes.Length);
                    ticksEmitted++;
                }
                stdout.Flush();
            }
        }
        catch (IOException)
        {
            // Downstream pipe (FFmpeg) closed cleanly — exit
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("[WasapiCapture] Fatal: " + ex.Message);
        }
        finally
        {
            _running = false;
            try { timeEndPeriod(1); } catch { }
        }

        return 0;
    }
}
