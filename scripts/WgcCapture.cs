using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Windows.Graphics;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

// Native Windows Graphics Capture (WGC) + Direct3D 11 Screen Capture Helper for Prism Soundboard
// Uses the exact same WGC + D3D11 push-capture + CFR pacer architecture as Ombra:
//   - Captures primary monitor via IGraphicsCaptureItemInterop::CreateForMonitor
//   - Works on Windows 10/11 even when legacy GDI (gdigrab) or DXGI Desktop Duplication (ddagrab) fail with Error 5
//   - Streams constant-framerate BGRA frames to stdout for direct GPU encoding (NVENC / AMF / QSV / x264)

class WgcCapture
{
    private const uint D3D11_SDK_VERSION = 7;
    private const uint D3D11_CREATE_DEVICE_BGRA_SUPPORT = 0x20;
    private const int D3D_DRIVER_TYPE_HARDWARE = 1;
    private const int D3D11_USAGE_STAGING = 3;
    private const uint D3D11_CPU_ACCESS_READ = 0x20000;
    private const int D3D11_MAP_READ = 1;
    private const uint MONITOR_DEFAULTTOPRIMARY = 1;

    private static readonly Guid IID_IDXGIDevice = new Guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
    private static readonly Guid IID_ID3D11Texture2D = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
    private static readonly Guid IID_IGraphicsCaptureItem = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X; public int Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct DXGI_SAMPLE_DESC { public uint Count; public uint Quality; }

    [StructLayout(LayoutKind.Sequential)]
    private struct D3D11_TEXTURE2D_DESC
    {
        public uint Width;
        public uint Height;
        public uint MipLevels;
        public uint ArraySize;
        public uint Format;
        public DXGI_SAMPLE_DESC SampleDesc;
        public int Usage;
        public uint BindFlags;
        public uint CPUAccessFlags;
        public uint MiscFlags;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct D3D11_MAPPED_SUBRESOURCE
    {
        public IntPtr pData;
        public uint RowPitch;
        public uint DepthPitch;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("d3d11.dll", CallingConvention = CallingConvention.StdCall)]
    private static extern int D3D11CreateDevice(
        IntPtr pAdapter,
        int DriverType,
        IntPtr Software,
        uint Flags,
        IntPtr pFeatureLevels,
        uint FeatureLevels,
        uint SDKVersion,
        out IntPtr ppDevice,
        out int pFeatureLevel,
        out IntPtr ppImmediateContext);

    [DllImport("d3d11.dll", CallingConvention = CallingConvention.StdCall)]
    private static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgiDevice, out IntPtr graphicsDevice);

    [DllImport("combase.dll", PreserveSig = true)]
    private static extern int RoGetActivationFactory(
        [MarshalAs(UnmanagedType.HString)] string activatableClassId,
        ref Guid iid,
        out IntPtr factory);

    [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGraphicsCaptureItemInterop
    {
        int CreateForWindow(IntPtr window, ref Guid iid, out IntPtr result);
        int CreateForMonitor(IntPtr monitor, ref Guid iid, out IntPtr result);
    }

    [ComImport, Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IDirect3DDxgiInterfaceAccess
    {
        int GetInterface(ref Guid iid, out IntPtr p);
    }

    // D3D11 vtable delegates
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int CreateTexture2DDelegate(IntPtr device, ref D3D11_TEXTURE2D_DESC desc, IntPtr initialData, out IntPtr texture);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate void CopyResourceDelegate(IntPtr ctx, IntPtr dst, IntPtr src);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate int MapDelegate(IntPtr ctx, IntPtr resource, uint subresource, int mapType, uint mapFlags, out D3D11_MAPPED_SUBRESOURCE mapped);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate void UnmapDelegate(IntPtr ctx, IntPtr resource, uint subresource);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    private delegate void GetDescDelegate(IntPtr tex, out D3D11_TEXTURE2D_DESC desc);

    private static T GetVTableDelegate<T>(IntPtr comObj, int vtableIndex) where T : class
    {
        IntPtr vtable = Marshal.ReadIntPtr(comObj);
        IntPtr fnPtr = Marshal.ReadIntPtr(vtable, vtableIndex * IntPtr.Size);
        return Marshal.GetDelegateForFunctionPointer(fnPtr, typeof(T)) as T;
    }

    private static volatile bool _running = true;
    private static readonly object _frameLock = new object();
    private static byte[] _latestFrame = null;
    private static bool _hasFrame = false;
    private static int _width = 0;
    private static int _height = 0;

    static int Main(string[] args)
    {
        int targetFps = 60;
        if (args.Length > 0)
        {
            int parsed;
            if (int.TryParse(args[0], out parsed) && parsed >= 10 && parsed <= 120)
                targetFps = parsed;
        }

        // Per-monitor DPI aware v2 so monitor dimensions are true physical pixels
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }

        IntPtr d3dDevicePtr = IntPtr.Zero;
        IntPtr d3dContextPtr = IntPtr.Zero;
        IntPtr dxgiDevicePtr = IntPtr.Zero;
        IntPtr winrtDevicePtr = IntPtr.Zero;
        IntPtr stagingTexPtr = IntPtr.Zero;
        Direct3D11CaptureFramePool framePool = null;
        GraphicsCaptureSession session = null;

        try
        {
            int featureLevel;
            int hr = D3D11CreateDevice(
                IntPtr.Zero,
                D3D_DRIVER_TYPE_HARDWARE,
                IntPtr.Zero,
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                IntPtr.Zero,
                0,
                D3D11_SDK_VERSION,
                out d3dDevicePtr,
                out featureLevel,
                out d3dContextPtr);

            if (hr != 0 || d3dDevicePtr == IntPtr.Zero)
            {
                Console.Error.WriteLine("[WgcCapture] D3D11CreateDevice failed: 0x" + hr.ToString("X8"));
                return 1;
            }

            Guid dxgiGuid = IID_IDXGIDevice;
            hr = Marshal.QueryInterface(d3dDevicePtr, ref dxgiGuid, out dxgiDevicePtr);
            if (hr != 0 || dxgiDevicePtr == IntPtr.Zero)
            {
                Console.Error.WriteLine("[WgcCapture] QueryInterface(IDXGIDevice) failed: 0x" + hr.ToString("X8"));
                return 1;
            }

            hr = CreateDirect3D11DeviceFromDXGIDevice(dxgiDevicePtr, out winrtDevicePtr);
            if (hr != 0 || winrtDevicePtr == IntPtr.Zero)
            {
                Console.Error.WriteLine("[WgcCapture] CreateDirect3D11DeviceFromDXGIDevice failed: 0x" + hr.ToString("X8"));
                return 1;
            }

            IDirect3DDevice winrtDevice = (IDirect3DDevice)Marshal.GetObjectForIUnknown(winrtDevicePtr);

            // Create GraphicsCaptureItem for the primary monitor (same as Ombra's CreateForMonitor)
            Guid interopGuid = typeof(IGraphicsCaptureItemInterop).GUID;
            IntPtr factoryPtr;
            hr = RoGetActivationFactory("Windows.Graphics.Capture.GraphicsCaptureItem", ref interopGuid, out factoryPtr);
            if (hr != 0 || factoryPtr == IntPtr.Zero)
            {
                Console.Error.WriteLine("[WgcCapture] RoGetActivationFactory failed: 0x" + hr.ToString("X8"));
                return 1;
            }

            IGraphicsCaptureItemInterop interop = (IGraphicsCaptureItemInterop)Marshal.GetObjectForIUnknown(factoryPtr);
            Marshal.Release(factoryPtr);

            IntPtr hMonitor = MonitorFromPoint(new POINT { X = 0, Y = 0 }, MONITOR_DEFAULTTOPRIMARY);
            Guid itemGuid = IID_IGraphicsCaptureItem;
            IntPtr itemPtr;
            hr = interop.CreateForMonitor(hMonitor, ref itemGuid, out itemPtr);
            if (hr != 0 || itemPtr == IntPtr.Zero)
            {
                Console.Error.WriteLine("[WgcCapture] CreateForMonitor failed: 0x" + hr.ToString("X8"));
                return 1;
            }

            GraphicsCaptureItem item = (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(itemPtr);
            Marshal.Release(itemPtr);

            _width = item.Size.Width;
            _height = item.Size.Height;
            // Ensure even dimensions for H.264 NV12
            int outWidth = _width & ~1;
            int outHeight = _height & ~1;
            int outStride = outWidth * 4;
            int frameBytes = outStride * outHeight;

            _latestFrame = new byte[frameBytes];
            byte[] writeBuf = new byte[frameBytes];

            // Create reusable CPU-readable staging texture on D3D11 device
            D3D11_TEXTURE2D_DESC stagingDesc = new D3D11_TEXTURE2D_DESC
            {
                Width = (uint)_width,
                Height = (uint)_height,
                MipLevels = 1,
                ArraySize = 1,
                Format = 87, // DXGI_FORMAT_B8G8R8A8_UNORM
                SampleDesc = new DXGI_SAMPLE_DESC { Count = 1, Quality = 0 },
                Usage = D3D11_USAGE_STAGING,
                BindFlags = 0,
                CPUAccessFlags = D3D11_CPU_ACCESS_READ,
                MiscFlags = 0
            };

            // ID3D11Device::CreateTexture2D is vtable index 5
            CreateTexture2DDelegate createTex2D = GetVTableDelegate<CreateTexture2DDelegate>(d3dDevicePtr, 5);
            hr = createTex2D(d3dDevicePtr, ref stagingDesc, IntPtr.Zero, out stagingTexPtr);
            if (hr != 0 || stagingTexPtr == IntPtr.Zero)
            {
                Console.Error.WriteLine("[WgcCapture] CreateTexture2D(staging) failed: 0x" + hr.ToString("X8"));
                return 1;
            }

            // ID3D11DeviceContext vtable indices: Map=14, Unmap=15, CopyResource=47
            MapDelegate mapFn = GetVTableDelegate<MapDelegate>(d3dContextPtr, 14);
            UnmapDelegate unmapFn = GetVTableDelegate<UnmapDelegate>(d3dContextPtr, 15);
            CopyResourceDelegate copyResFn = GetVTableDelegate<CopyResourceDelegate>(d3dContextPtr, 47);

            framePool = Direct3D11CaptureFramePool.CreateFreeThreaded(
                winrtDevice,
                DirectXPixelFormat.B8G8R8A8UIntNormalized,
                2,
                item.Size);

            framePool.FrameArrived += (pool, eventArgs) =>
            {
                if (!_running) return;
                try
                {
                    using (Direct3D11CaptureFrame frame = pool.TryGetNextFrame())
                    {
                        if (frame == null) return;
                        IDirect3DDxgiInterfaceAccess access = (IDirect3DDxgiInterfaceAccess)(object)frame.Surface;
                        Guid texGuid = IID_ID3D11Texture2D;
                        IntPtr srcTexPtr;
                        if (access.GetInterface(ref texGuid, out srcTexPtr) != 0 || srcTexPtr == IntPtr.Zero)
                            return;

                        try
                        {
                            // ID3D11Texture2D::GetDesc is vtable index 10
                            GetDescDelegate getDesc = GetVTableDelegate<GetDescDelegate>(srcTexPtr, 10);
                            D3D11_TEXTURE2D_DESC srcDesc;
                            getDesc(srcTexPtr, out srcDesc);
                            if (srcDesc.Width != (uint)_width || srcDesc.Height != (uint)_height)
                                return;

                            copyResFn(d3dContextPtr, stagingTexPtr, srcTexPtr);

                            D3D11_MAPPED_SUBRESOURCE mapped;
                            if (mapFn(d3dContextPtr, stagingTexPtr, 0, D3D11_MAP_READ, 0, out mapped) == 0)
                            {
                                try
                                {
                                    lock (_frameLock)
                                    {
                                        if (mapped.RowPitch == (uint)outStride && outWidth == _width)
                                        {
                                            Marshal.Copy(mapped.pData, _latestFrame, 0, frameBytes);
                                        }
                                        else
                                        {
                                            long srcAddr = mapped.pData.ToInt64();
                                            for (int y = 0; y < outHeight; y++)
                                            {
                                                Marshal.Copy(new IntPtr(srcAddr + y * mapped.RowPitch), _latestFrame, y * outStride, outStride);
                                            }
                                        }
                                        _hasFrame = true;
                                    }
                                }
                                finally
                                {
                                    unmapFn(d3dContextPtr, stagingTexPtr, 0);
                                }
                            }
                        }
                        finally
                        {
                            Marshal.Release(srcTexPtr);
                        }
                    }
                }
                catch { }
            };

            session = framePool.CreateCaptureSession(item);
            try { session.IsCursorCaptureEnabled = true; } catch { }
            try { session.IsBorderRequired = false; } catch { }
            session.StartCapture();

            // Wait briefly for first frame so FFmpeg receives real video immediately
            for (int w = 0; w < 150 && !_hasFrame && _running; w++)
            {
                Thread.Sleep(10);
            }

            Console.Error.WriteLine("READY:" + outWidth + "x" + outHeight);
            Console.Error.Flush();

            // Constant-framerate pacer loop (exact Ombra CFR pacer model)
            Stream stdout = Console.OpenStandardOutput();
            Stopwatch sw = Stopwatch.StartNew();
            double frameIntervalMs = 1000.0 / targetFps;
            long frameCount = 0;

            while (_running)
            {
                double targetMs = (frameCount + 1) * frameIntervalMs;
                double nowMs = sw.Elapsed.TotalMilliseconds;
                if (nowMs < targetMs)
                {
                    int sleepMs = (int)(targetMs - nowMs);
                    if (sleepMs > 1) Thread.Sleep(sleepMs - 1);
                    while (sw.Elapsed.TotalMilliseconds < targetMs) Thread.SpinWait(50);
                }

                lock (_frameLock)
                {
                    Buffer.BlockCopy(_latestFrame, 0, writeBuf, 0, frameBytes);
                }

                stdout.Write(writeBuf, 0, frameBytes);
                frameCount++;
            }
        }
        catch (IOException)
        {
            // Downstream FFmpeg pipe closed cleanly
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("[WgcCapture] Error: " + ex.Message);
            return 1;
        }
        finally
        {
            _running = false;
            try { if (session != null) session.Dispose(); } catch { }
            try { if (framePool != null) framePool.Dispose(); } catch { }
            if (stagingTexPtr != IntPtr.Zero) Marshal.Release(stagingTexPtr);
            if (winrtDevicePtr != IntPtr.Zero) Marshal.Release(winrtDevicePtr);
            if (dxgiDevicePtr != IntPtr.Zero) Marshal.Release(dxgiDevicePtr);
            if (d3dContextPtr != IntPtr.Zero) Marshal.Release(d3dContextPtr);
            if (d3dDevicePtr != IntPtr.Zero) Marshal.Release(d3dDevicePtr);
        }

        return 0;
    }
}
