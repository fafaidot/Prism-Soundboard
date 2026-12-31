const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const AdmZip = require('adm-zip');
const { RemoteServer } = require('./remoteServer.cjs');
const { TunnelManager } = require('./tunnelManager.cjs');
const { replayEngine } = require('./replayEngine.cjs');

const remoteServer = new RemoteServer();
const tunnelManager = new TunnelManager();
let latestSoundsCache = null;

function getEffectiveSounds() {
  if (Array.isArray(latestSoundsCache)) return latestSoundsCache;
  latestSoundsCache = storageManager.loadSounds();
  return latestSoundsCache;
}

function broadcastVideoClipsUpdate(clips) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('video-clips-updated', clips);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('video-clips-updated', clips);
  }
  remoteServer.updateVideoClips(clips);
}

function commitRemoteSoundsChange(updatedSounds) {
  latestSoundsCache = updatedSounds;
  storageManager.saveSounds(updatedSounds, true);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('sounds-updated', updatedSounds);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('sounds-updated', updatedSounds);
  }
  remoteServer.updateSounds(updatedSounds);
}

process.on('uncaughtException', (err) => {
  try {
    fs.writeFileSync(path.join(__dirname, '../error.log'), err.stack || String(err));
  } catch (e) {}
});

const { app, BrowserWindow, ipcMain, shell, dialog, globalShortcut, Tray, Menu, nativeImage, session, desktopCapturer, protocol } = require('electron');
const { spawn, execFile, spawnSync } = require('child_process');

// Enable secure context privileges for file:// so WebCodecs (VideoEncoder, AudioEncoder) work in production
try {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'file',
      privileges: {
        standard: true,
        secure: true,
        allowServiceWorkers: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
} catch (e) {}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Prevent Windows from sleeping / de-prioritizing the event loop and GPU swapchain when in a game
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let hookProcess = null;
let controllerHookProcess = null;
const registeredHotkeys = new Map(); // normalizedKey -> soundId
const lastHotkeyTriggerTime = new Map(); // normalizedKey -> timestamp (for debounce)
let panicHotkey = 'Escape';
let playlistPanicHotkey = '';
let repeatLastHotkey = 'F7';
let overlayHotkey = 'F8';
let recordHotkey = 'F9';
let videoClipHotkey = 'F10';

function normalizeKey(k) {
  if (!k) return '';
  let str = k.trim().toLowerCase().replace(/\s+/g, '');
  if (!str) return '';

  const parts = str.split('+').filter(Boolean);
  if (parts.length === 0) return '';

  const modifiers = new Set();
  const keys = [];

  for (let p of parts) {
    if (p === 'esc') p = 'escape';
    p = p.replace(/numpad/g, 'num');
    p = p.replace(/nummultiply/g, 'nummult');
    p = p.replace(/numsubtract/g, 'numsub');
    p = p.replace(/numdecimal/g, 'numdec');
    p = p.replace(/numdivide/g, 'numdiv');

    if (p === 'ctrl' || p === 'control') modifiers.add('ctrl');
    else if (p === 'alt') modifiers.add('alt');
    else if (p === 'shift') modifiers.add('shift');
    else if (p === 'win' || p === 'meta' || p === 'cmd' || p === 'command') modifiers.add('win');
    else keys.push(p);
  }

  const canonical = [];
  if (modifiers.has('ctrl')) canonical.push('ctrl');
  if (modifiers.has('alt')) canonical.push('alt');
  if (modifiers.has('shift')) canonical.push('shift');
  if (modifiers.has('win')) canonical.push('win');
  canonical.push(...keys);

  return canonical.join('+');
}

const currentlyHeldKeys = new Set();
const keyPressTimestamps = new Map();

function startGlobalKeyHook() {
  if (hookProcess) {
    try {
      hookProcess.kill();
    } catch (e) {}
    hookProcess = null;
  }

  const localHook = path.join(__dirname, '../bin/GlobalKeyHook.exe');
  const resHook = path.join(process.resourcesPath || '', 'bin/GlobalKeyHook.exe');
  const hookExe = fs.existsSync(localHook) ? localHook : fs.existsSync(resHook) ? resHook : null;
  if (!hookExe) {
    console.warn('[GlobalKeyHook] Not found at local or resources path');
    return;
  }

  try {
    hookProcess = spawn(hookExe, [], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let buffer = '';
    hookProcess.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (let rawLine of lines) {
        const line = rawLine.trim();
        if (line.startsWith('KEY_DOWN:')) {
          const rawKey = line.substring(9).trim();
          handleHookKeyDown(rawKey);
        } else if (line.startsWith('KEY_UP:')) {
          const rawKey = line.substring(7).trim();
          handleHookKeyUp(rawKey);
        } else if (line.startsWith('KEY:')) {
          // Backward compatibility fallback
          const rawKey = line.substring(4).trim();
          handleHookKeyDown(rawKey);
        } else if (line === 'READY') {
          console.log('[GlobalKeyHook] Hook process READY. Low-level keyboard hook active.');
        }
      }
    });

    hookProcess.stderr.on('data', (chunk) => {
      console.warn('[GlobalKeyHook stderr]', chunk.toString().trim());
    });

    hookProcess.on('exit', (code, signal) => {
      console.warn(`[GlobalKeyHook] Process exited with code ${code}, signal ${signal}`);
      hookProcess = null;
      // Auto-restart hook if app is still active
      if (!app.isQuitting) {
        setTimeout(() => {
          if (!app.isQuitting && !hookProcess) {
            console.log('[GlobalKeyHook] Auto-restarting keyboard hook...');
            startGlobalKeyHook();
    startControllerHook();
          }
        }, 1500);
      }
    });

    console.log('[GlobalKeyHook] Low-level keyboard hook process started.');
  } catch (err) {
    console.warn('[GlobalKeyHook] Error starting hook:', err);
  }
}

function startControllerHook() {
  if (controllerHookProcess) {
    try {
      controllerHookProcess.kill();
    } catch (e) {}
    controllerHookProcess = null;
  }

  const localHook = path.join(__dirname, '../bin/ControllerHook.exe');
  const resHook = path.join(process.resourcesPath || '', 'bin/ControllerHook.exe');
  const hookExe = fs.existsSync(localHook) ? localHook : fs.existsSync(resHook) ? resHook : null;
  if (!hookExe) {
    console.warn('[ControllerHook] Not found at local or resources path');
    return;
  }

  try {
    controllerHookProcess = spawn(hookExe, [], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let buffer = '';
    controllerHookProcess.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (let rawLine of lines) {
        const line = rawLine.trim();
        if (line === 'PS_DOUBLE_TAP') {
          console.log('[ControllerHook] PS/Guide button double-tap detected -> toggling overlay');
          toggleOverlayWindow();
        } else if (line.startsWith('CTRL:')) {
          const action = line.substring(5).trim();
          if (isOverlayOpen && overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('controller-input', action);
          }
        } else if (line === 'READY') {
          console.log('[ControllerHook] Ready. Listening for PS/Guide button double-tap.');
        }
      }
    });

    controllerHookProcess.stderr.on('data', (chunk) => {
      console.warn('[ControllerHook stderr]', chunk.toString().trim());
    });

    controllerHookProcess.on('exit', (code, signal) => {
      console.warn(`[ControllerHook] Process exited with code ${code}, signal ${signal}`);
      controllerHookProcess = null;
      if (!app.isQuitting) {
        setTimeout(() => {
          if (!app.isQuitting && !controllerHookProcess) {
            startControllerHook();
          }
        }, 2500);
      }
    });
  } catch (err) {
    console.warn('[ControllerHook] Error starting hook:', err);
  }
}

function handleHookKeyUp(rawKey) {
  const norm = normalizeKey(rawKey);
  if (!norm) return;

  currentlyHeldKeys.delete(norm);

  // If a modifier was released, purge all chords containing that modifier
  if (norm === 'ctrl' || norm === 'control') {
    for (const key of currentlyHeldKeys) {
      if (key.includes('ctrl') || key.includes('control')) currentlyHeldKeys.delete(key);
    }
  } else if (norm === 'alt') {
    for (const key of currentlyHeldKeys) {
      if (key.includes('alt')) currentlyHeldKeys.delete(key);
    }
  } else if (norm === 'shift') {
    for (const key of currentlyHeldKeys) {
      if (key.includes('shift')) currentlyHeldKeys.delete(key);
    }
  } else if (norm === 'win') {
    for (const key of currentlyHeldKeys) {
      if (key.includes('win')) currentlyHeldKeys.delete(key);
    }
  } else {
    // If a regular key was released, purge any chord containing that key
    for (const key of currentlyHeldKeys) {
      if (key === norm || key.endsWith('+' + norm) || key.startsWith(norm + '+') || key.includes('+' + norm + '+')) {
        currentlyHeldKeys.delete(key);
      }
    }
  }
}

let isOverlayOpen = false;
let lastOverlayToggleTime = 0;
let lastOverlayBounds = { x: null, y: null, width: 1480, height: 700 };

function hideOverlayWindow() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  isOverlayOpen = false;
  try {
    // Keep DWM GPU surface hot in VRAM (no .hide() teardown) while making window
    // 100% invisible, click-through, and unfocusable so games keep full input & Alt+Tab stays clean.
    overlayWindow.setOpacity(0);
    overlayWindow.setIgnoreMouseEvents(true, { forward: true });
    overlayWindow.setFocusable(false);
    overlayWindow.blur();
    overlayWindow.webContents.send('overlay-visibility-changed', false);
  } catch (e) {}
}

function showOverlayWindow() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    createOverlayWindow();
  }
  isOverlayOpen = true;
  try {
    const { screen } = require('electron');
    const cursorPoint = screen.getCursorScreenPoint();
    const activeDisplay = screen.getDisplayNearestPoint(cursorPoint);
    const bounds = activeDisplay.bounds;
    const overlayWidth = 1480;
    const overlayHeight = 700;
    const x = Math.round(bounds.x + (bounds.width - overlayWidth) / 2);
    const y = Math.round(bounds.y + (bounds.height - overlayHeight) / 2);

    // Only call setBounds when monitor/coordinates actually changed (avoids Chromium WM_SIZE reflow)
    if (lastOverlayBounds.x !== x || lastOverlayBounds.y !== y) {
      lastOverlayBounds = { x, y, width: overlayWidth, height: overlayHeight };
      overlayWindow.setBounds(lastOverlayBounds);
    }

    overlayWindow.setFocusable(true);
    overlayWindow.setIgnoreMouseEvents(false);
    if (!overlayWindow.isVisible()) {
      overlayWindow.show();
    }
    overlayWindow.setOpacity(1);
    overlayWindow.moveTop();
    overlayWindow.focus();
    overlayWindow.webContents.send('overlay-visibility-changed', true);
  } catch (e) {}
}

function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return;

  const { screen } = require('electron');
  const primaryBounds = screen.getPrimaryDisplay().bounds;
  const overlayWidth = 1480;
  const overlayHeight = 700;
  const initX = Math.round(primaryBounds.x + (primaryBounds.width - overlayWidth) / 2);
  const initY = Math.round(primaryBounds.y + (primaryBounds.height - overlayHeight) / 2);
  lastOverlayBounds = { x: initX, y: initY, width: overlayWidth, height: overlayHeight };

  overlayWindow = new BrowserWindow({
    x: initX,
    y: initY,
    width: overlayWidth,
    height: overlayHeight,
    frame: false,
    transparent: false,
    backgroundColor: '#060608',
    backgroundMaterial: 'none',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: false,
      webSecurity: false,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true);
  disableWin11WindowBorder(overlayWindow);

  const isDev = process.env.NODE_ENV === 'development';
  const hasDevServer = process.env.VITE_DEV_SERVER_URL;

  if (isDev && hasDevServer) {
    overlayWindow.loadURL(`${hasDevServer}?overlay=true`);
  } else if (fs.existsSync(path.join(__dirname, '../dist/index.html'))) {
    overlayWindow.loadFile(path.join(__dirname, '../dist/index.html'), { query: { overlay: 'true' } });
  } else {
    overlayWindow.loadURL('http://localhost:5173?overlay=true');
  }

  // Pre-warm the DirectX DWM surface once and keep it hot at opacity 0 (click-through, unfocusable)
  overlayWindow.once('ready-to-show', () => {
    try {
      overlayWindow.setOpacity(0);
      overlayWindow.setIgnoreMouseEvents(true, { forward: true });
      overlayWindow.setFocusable(false);
      overlayWindow.showInactive();
    } catch (e) {}
  });

  // Hydrate initial state once after load (subsequent updates stream live via IPC)
  overlayWindow.webContents.once('did-finish-load', () => {
    try {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('settings-sync', storageManager.loadSettings());
        overlayWindow.webContents.send('sounds-updated', getEffectiveSounds());
        overlayWindow.webContents.send('video-clips-updated', storageManager.loadVideoClips());
        overlayWindow.webContents.send('deleted-sounds-updated', storageManager.loadDeletedSounds());
        overlayWindow.webContents.send('playlists-updated', storageManager.loadPlaylists());
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('request-overlay-sync');
      }
    } catch (e) {}
  });

  // Hide on blur (e.g. clicking into game, alt-tab, clicking off)
  overlayWindow.on('blur', () => {
    if (isOverlayOpen) {
      hideOverlayWindow();
    }
  });
}

function toggleOverlayWindow() {
  const now = Date.now();
  if (now - lastOverlayToggleTime < 120) {
    return;
  }
  lastOverlayToggleTime = now;

  if (isOverlayOpen) {
    hideOverlayWindow();
  } else {
    showOverlayWindow();
  }
}

function handleHookKeyDown(rawKey) {
  const norm = normalizeKey(rawKey);
  if (!norm) return;

  // STRICT SINGLE-TRIGGER: The user MUST physically release (let go of) the button before it can trigger again.
  // Windows sends repeated KEY_DOWN events while a button is held down; we ignore all repeated keydowns!
  if (currentlyHeldKeys.has(norm)) {
    return;
  }
  currentlyHeldKeys.add(norm);

  // Check panic hotkey
  if (panicHotkey && norm === normalizeKey(panicHotkey)) {
    console.log('[GlobalKeyHook] -> Triggering Panic Hotkey');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('panic-hotkey-triggered');
    }
    return;
  }

  // Check playlist-only panic hotkey
  if (playlistPanicHotkey && norm === normalizeKey(playlistPanicHotkey)) {
    console.log('[GlobalKeyHook] -> Triggering Playlist Panic Hotkey');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('playlist-panic-hotkey-triggered');
    }
    return;
  }

  // Check repeat last sound hotkey
  if (repeatLastHotkey && norm === normalizeKey(repeatLastHotkey)) {
    console.log('[GlobalKeyHook] -> Triggering Repeat Last Hotkey');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('repeat-last-hotkey-triggered');
    }
    return;
  }

  // Check overlay hotkey (Toggle in-game soundboard overlay)
  if (overlayHotkey && norm === normalizeKey(overlayHotkey)) {
    console.log('[GlobalKeyHook] -> Triggering Overlay Hotkey');
    toggleOverlayWindow();
    return;
  }

  // Check record mic / quick clip hotkey
  if (recordHotkey && norm === normalizeKey(recordHotkey)) {
    console.log('[GlobalKeyHook] -> Triggering Record Hotkey');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('record-hotkey-triggered');
    }
    return;
  }

  // Check screen video clip hotkey (instant replay clip)
  if (videoClipHotkey && norm === normalizeKey(videoClipHotkey)) {
    console.log('[GlobalKeyHook] -> Triggering Video Clip Hotkey');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('video-clip-hotkey-triggered');
    }
    return;
  }

  // Check sound hotkey (only trigger in mainWindow which owns audioEngine; overlay stays synced via active-sounds-updated)
  const soundId = registeredHotkeys.get(norm);
  if (soundId) {
    console.log(`[GlobalKeyHook] -> Triggering Sound Hotkey '${norm}' for soundId: '${soundId}'`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('hotkey-triggered', soundId);
    }
  }
}

const APP_ICON_PATH = fs.existsSync(path.join(__dirname, '../icon.ico'))
  ? path.join(__dirname, '../icon.ico')
  : fs.existsSync(path.join(process.resourcesPath || '', 'app.asar/icon.ico'))
  ? path.join(process.resourcesPath || '', 'app.asar/icon.ico')
  : path.join(__dirname, 'icon.ico');

const APP_PNG_ICON_PATH = fs.existsSync(path.join(__dirname, '../src/assets/Prism.png'))
  ? path.join(__dirname, '../src/assets/Prism.png')
  : fs.existsSync(path.join(__dirname, '../dist/Prism.png'))
  ? path.join(__dirname, '../dist/Prism.png')
  : fs.existsSync(path.join(process.resourcesPath || '', 'app.asar/dist/Prism.png'))
  ? path.join(process.resourcesPath || '', 'app.asar/dist/Prism.png')
  : APP_ICON_PATH;

function getAppNativeIcon() {
  if (fs.existsSync(APP_PNG_ICON_PATH)) {
    const img = nativeImage.createFromPath(APP_PNG_ICON_PATH);
    if (!img.isEmpty()) return img;
  }
  if (fs.existsSync(APP_ICON_PATH)) {
    const img = nativeImage.createFromPath(APP_ICON_PATH);
    if (!img.isEmpty()) return img;
  }
  return null;
}

// Ensure consistent app name and Windows taskbar grouping
app.setName('Prism Soundboard');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.prism.soundboard');
}

// Storage directories & Mainstream Storage Engine
const { storageManager } = require('./storageManager.cjs');
storageManager.init(app);

const APP_DATA_ROOT = storageManager.appDataRoot;
const USER_DATA_DIR = storageManager.userDataDir;
const SOUNDS_FILE = storageManager.soundsFile;
const DELETED_SOUNDS_FILE = storageManager.deletedSoundsFile;
const CLIPS_FILE = storageManager.clipsFile;
const SETTINGS_FILE = storageManager.settingsFile;

let activeStorageRoot = storageManager.activeStorageRoot;
let AUDIO_DIR = storageManager.audioDir;
let VIDEOS_DIR = storageManager.videosDir;
let DELETED_DIR = storageManager.recycleDir;

function ensureStorageDirectories() {
  storageManager.ensureDirectories();
  activeStorageRoot = storageManager.activeStorageRoot;
  AUDIO_DIR = storageManager.audioDir;
  VIDEOS_DIR = storageManager.videosDir;
  DELETED_DIR = storageManager.recycleDir;
}

let videosWatcher = null;

function startVideosDirectoryWatcher() {
  if (videosWatcher) {
    try { videosWatcher.close(); } catch (e) {}
    videosWatcher = null;
  }
  const currentVideosDir = storageManager.videosDir;
  if (!fs.existsSync(currentVideosDir)) return;
  try {
    videosWatcher = fs.watch(currentVideosDir, { persistent: false }, (eventType, filename) => {
      if (eventType === 'rename' && filename) {
        const fullPath = path.join(currentVideosDir, filename);
        // If file no longer exists, it was deleted — sync the clips JSON
        if (!fs.existsSync(fullPath)) {
          try {
            const clips = storageManager.loadVideoClips();
            const updated = clips.filter(c => path.basename(c.filePath) !== filename);
            if (updated.length !== clips.length) {
              storageManager.saveVideoClips(updated, true);
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('video-clips-updated', updated);
              }
              if (overlayWindow && !overlayWindow.isDestroyed()) {
                overlayWindow.webContents.send('video-clips-updated', updated);
              }
              remoteServer.updateVideoClips(updated);
              console.log(`[VideoWatch] Removed deleted clip from list: ${filename}`);
            }
          } catch (e) {
            console.warn('[VideoWatch] Error syncing deleted clip:', e);
          }
        }
      }
    });
    videosWatcher.on('error', err => console.warn('[VideoWatch] Watcher error:', err));
    console.log(`[VideoWatch] Watching ${currentVideosDir} for file deletions`);
  } catch (e) {
    console.warn('[VideoWatch] Could not start watcher:', e);
  }
}

// Read saved hotkeys on startup
try {
  const s = storageManager.loadSettings();
  if (s.panicHotkey) panicHotkey = s.panicHotkey;
  if (typeof s.playlistPanicHotkey === 'string') playlistPanicHotkey = s.playlistPanicHotkey;
  if (s.repeatLastHotkey) repeatLastHotkey = s.repeatLastHotkey;
  if (s.overlayHotkey) overlayHotkey = s.overlayHotkey;
  if (s.recordHotkey) recordHotkey = s.recordHotkey;
  if (s.videoClipHotkey) videoClipHotkey = s.videoClipHotkey;
} catch (e) {}

// Locate yt-dlp binary (prefer unpacked onedir build to avoid PyInstaller %TEMP% extraction overhead)
function getYtDlpPath() {
  const localUnpacked = path.join(__dirname, '../bin/yt-dlp/yt-dlp.exe');
  if (fs.existsSync(localUnpacked)) {
    return localUnpacked;
  }
  const appUnpacked = path.join(process.resourcesPath || '', 'bin/yt-dlp/yt-dlp.exe');
  if (fs.existsSync(appUnpacked)) {
    return appUnpacked;
  }
  const localBin = path.join(__dirname, '../bin/yt-dlp.exe');
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  const appBin = path.join(process.resourcesPath || '', 'bin/yt-dlp.exe');
  if (fs.existsSync(appBin)) {
    return appBin;
  }
  return 'yt-dlp';
}

// Locate WasapiCapture native dual-stream audio helper
function getWasapiCapturePath() {
  const localBin = path.join(__dirname, '../bin/WasapiCapture.exe');
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  const appBin = path.join(process.resourcesPath || '', 'bin/WasapiCapture.exe');
  if (fs.existsSync(appBin)) {
    return appBin;
  }
  return null;
}

// Locate WgcCapture native Windows Graphics Capture (WGC + D3D11) helper
function getWgcCapturePath() {
  const localBin = path.join(__dirname, '../bin/WgcCapture.exe');
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  const appBin = path.join(process.resourcesPath || '', 'bin/WgcCapture.exe');
  if (fs.existsSync(appBin)) {
    return appBin;
  }
  return null;
}

// Locate ffmpeg binary
function getFfmpegPath() {
  const localBin = path.join(__dirname, '../bin/ffmpeg.exe');
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  const appBin = path.join(process.resourcesPath || '', 'bin/ffmpeg.exe');
  if (fs.existsSync(appBin)) {
    return appBin;
  }
  try {
    const ffmpegStatic = require('ffmpeg-static');
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
  } catch (e) {}
  return 'ffmpeg';
}

function normalizeAccelerator(key) {
  if (!key) return null;
  let str = key.trim();

  // Common replacements
  str = str.replace(/Control/gi, 'CommandOrControl');
  str = str.replace(/Ctrl/gi, 'CommandOrControl');
  
  // Numpad handling
  str = str.replace(/Numpad\s*(\d)/gi, 'num$1');
  str = str.replace(/Num\s*(\d)/gi, 'num$1');
  str = str.replace(/NumpadAdd/gi, 'numadd');
  str = str.replace(/NumpadSubtract/gi, 'numsub');
  str = str.replace(/NumpadMultiply/gi, 'nummult');
  str = str.replace(/NumpadDivide/gi, 'numdiv');
  str = str.replace(/NumpadDecimal/gi, 'numdec');

  return str;
}

function createTray() {
  const baseIcon = getAppNativeIcon();
  const trayIcon = baseIcon
    ? baseIcon.resize({ width: 16, height: 16 })
    : nativeImage.createFromBuffer(
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAP0lEQVR42mNkYPj/n4EAYCJGEwfV0cMwdgMhGg9gGE11cANgGrAZhA0wo7l3NMyGMwK/GbgkGEg1kN5OIEQDAAB20CHv8Z0T8AAAAABJRU5ErkJggg==',
          'base64'
        )
      );

  tray = new Tray(trayIcon);
  tray.setToolTip('Prism Soundboard');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Prism Soundboard',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Stop All Sounds',
      click: () => {
        if (mainWindow) {
          mainWindow.webContents.send('panic-hotkey-triggered');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Exit',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);

  const showOrRestoreWindow = () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  };

  tray.setContextMenu(contextMenu);

  // Single-click on the tray icon immediately opens and focuses the main window
  tray.on('click', () => {
    showOrRestoreWindow();
  });

  tray.on('double-click', () => {
    showOrRestoreWindow();
  });
}

function disableWin11WindowBorder(win) {
  if (process.platform !== 'win32' || !win || win.isDestroyed()) return;
  try {
    const hwndBuf = win.getNativeWindowHandle();
    const hwnd = hwndBuf.length >= 8 ? hwndBuf.readBigUInt64LE(0).toString() : hwndBuf.readUInt32LE(0).toString();
    const ps = [
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public class DwmBorder {',
      '  [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref uint val, int size);',
      '}',
      '"@',
      `[uint32]$none = 0xFFFFFFFE`,
      `[void][DwmBorder]::DwmSetWindowAttribute([IntPtr]${hwnd}, 34, [ref]$none, 4)`,
    ].join('\n');
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true,
      timeout: 3000,
    }, () => {});
  } catch (_) {}
}

function createWindow() {
  const windowIcon = getAppNativeIcon() || (fs.existsSync(APP_ICON_PATH) ? APP_ICON_PATH : undefined);
  mainWindow = new BrowserWindow({
    width: 1260,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#060608',
    icon: windowIcon,
    show: process.env.NODE_ENV === 'development' && !process.argv.includes('--hidden'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: true,
      webSecurity: false, // Allows playing local audio smoothly
      backgroundThrottling: false, // Prevents background sleeping / input freeze when gaming
    },
  });

  if (windowIcon && process.platform === 'win32') {
    try {
      mainWindow.setIcon(windowIcon);
    } catch (_) {}
  }
  disableWin11WindowBorder(mainWindow);

  // Instantly invalidate and repaint when alt-tabbing or focusing from a game
  mainWindow.on('focus', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.invalidate();
    }
  });

  const isDev = process.env.NODE_ENV === 'development';
  const hasDevServer = process.env.VITE_DEV_SERVER_URL;

  if (isDev && hasDevServer) {
    mainWindow.loadURL(hasDevServer);
  } else if (fs.existsSync(path.join(__dirname, '../dist/index.html'))) {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }

  mainWindow.webContents.on('console-message', (_event, _level, message) => {
    console.log('[Renderer]', message);
  });

  // Allow F12 or Ctrl+Shift+I to open DevTools
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown') {
      if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
        mainWindow.webContents.toggleDevTools();
        event.preventDefault();
      }
    }
  });

  let initialRevealDone = false;
  const revealInitialWindow = () => {
    if (initialRevealDone || !mainWindow || mainWindow.isDestroyed()) return;
    initialRevealDone = true;

    let shouldStartInTray = false;
    try {
      if (fs.existsSync(SETTINGS_FILE)) {
        const s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
        if (s.startInTray) {
          shouldStartInTray = true;
        }
      }
    } catch (err) {}

    // Check if app was launched with --hidden flag (common for boot auto-start)
    // In development (npm run dev), always show the window unless --hidden was explicitly passed
    const isDevMode = process.env.NODE_ENV === 'development';
    if (process.argv.includes('--hidden') || (shouldStartInTray && !isDevMode)) {
      console.log('[MainWindow] Starting hidden in tray');
      mainWindow.hide();
    } else {
      console.log('[MainWindow] Showing main window');
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }

    // Automatic Startup Update Check (checks 3.5s after window shows)
    setTimeout(async () => {
      try {
        const update = await fetchLatestGitHubRelease();
        if (update && update.hasUpdate && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('startup-update-available', update);
        }
      } catch (e) {}
    }, 3500);
  };

  mainWindow.once('ready-to-show', revealInitialWindow);
  mainWindow.webContents.once('did-finish-load', () => {
    setTimeout(revealInitialWindow, 300);
  });

  mainWindow.on('close', (e) => {
    // If minimizeToTray is configured, hide instead of quitting
    let shouldTray = true;
    try {
      if (fs.existsSync(SETTINGS_FILE)) {
        const s = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
        if (s.minimizeToTray === false) {
          shouldTray = false;
        }
      }
    } catch (err) {}

    if (!app.isQuitting && shouldTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

function ensurePhysicalDefaultSpeakers() {
  // Run asynchronously without blocking application initialization or freezing UI input
  setTimeout(() => {
    const psScript = `
      $script = @"
using System;
using System.Runtime.InteropServices;
public class CoreAudioHelper {
    [ComImport]
    [Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]
    private class _PolicyConfigClient {}

    [ComImport]
    [Guid("f8679f50-850a-41cf-9c72-430f290290c8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig {
        void Unused1(); void Unused2(); void Unused3(); void Unused4(); void Unused5();
        void Unused6(); void Unused7(); void Unused8(); void Unused9(); void Unused10();
        [PreserveSig]
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string devId, int role);
    }

    public static int SetDefault(string devId) {
        try {
            IPolicyConfig policy = (IPolicyConfig)new _PolicyConfigClient();
            policy.SetDefaultEndpoint(devId, 0);
            policy.SetDefaultEndpoint(devId, 1);
            policy.SetDefaultEndpoint(devId, 2);
            return 0;
        } catch { return -1; }
    }
}
"@
      Add-Type -TypeDefinition $script -ErrorAction SilentlyContinue
      $render = Get-ChildItem "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render" | ForEach-Object {
          $p = Get-ItemProperty "$($_.PSPath)\\Properties" -ErrorAction SilentlyContinue
          if ($p) { [PSCustomObject]@{ Id = $_.PSChildName; Desc = $p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2' } }
      }
      $target = $render | Where-Object { ($_.Desc -like "*Headset Earphone*" -or $_.Desc -like "*HyperX*" -or $_.Desc -like "*Realtek*") -and ($_.Desc -notlike "*CABLE*") } | Select-Object -First 1
      if ($target) {
          [CoreAudioHelper]::SetDefault($target.Id)
      }
    `.replace(/\r?\n\s*/g, ' ');

    try {
      const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], { windowsHide: true });
      ps.unref();
    } catch (e) {}
  }, 1000);
}

  app.whenReady().then(() => {
    ensurePhysicalDefaultSpeakers();

    // Configure system audio loopback capture via session.setDisplayMediaRequestHandler
    if (session && session.defaultSession) {
      session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
        if (permission === 'media' || permission === 'display-capture') return true;
        return true;
      });
      session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        callback(true);
      });

      // Intercept navigator.mediaDevices.getDisplayMedia to provide screen video + system audio loopback
      session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
        try {
          const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
          const primaryScreen = sources[0];
          if (primaryScreen) {
            callback({
              video: primaryScreen,
              audio: 'loopback', // Captures Windows system audio loopback directly via WASAPI
            });
            return;
          }
        } catch (err) {
          console.warn('[setDisplayMediaRequestHandler] Error:', err);
        }
        callback({});
      });
    }

    createWindow();
    createOverlayWindow(); // Pre-warm transparent overlay immediately so in-game launch is instant with zero stutter!
    createTray();
    startGlobalKeyHook();
    startControllerHook();
    startVideosDirectoryWatcher();
    initRemoteServer().catch((err) => console.error('[RemoteServer] Init failed:', err));

    // Configure native GPU replay engine
    try {
      const { screen } = require('electron');
      const disp = screen.getPrimaryDisplay();
      const physW = Math.round((disp?.size?.width || 1920) * (disp?.scaleFactor || 1));
      const physH = Math.round((disp?.size?.height || 1080) * (disp?.scaleFactor || 1));
      const savedQuality = storageManager.loadSettings() || {};
      replayEngine.configure({
        ffmpegPath: getFfmpegPath(),
        wasapiPath: getWasapiCapturePath(),
        wgcPath: getWgcCapturePath(),
        width: physW,
        height: physH,
        fps: savedQuality.videoClipFps || 60,
        resolution: savedQuality.videoClipResolution || '1080p',
      });
    } catch (e) {
      replayEngine.configure({
        ffmpegPath: getFfmpegPath(),
        wasapiPath: getWasapiCapturePath(),
        wgcPath: getWgcCapturePath(),
      });
    }
  });

  app.on('before-quit', () => {
    app.isQuitting = true;
    if (clipToastHideTimer) clearTimeout(clipToastHideTimer);
    if (clipToastWindow && !clipToastWindow.isDestroyed()) {
      try { clipToastWindow.destroy(); } catch (_) {}
      clipToastWindow = null;
    }
    storageManager.flushSync();
  });

  app.on('will-quit', () => {
    storageManager.flushSync();
    replayEngine.stop();
    tunnelManager.stop();
    remoteServer.stop();
    if (hookProcess) {
      try {
        hookProcess.kill();
      } catch (e) {}
      hookProcess = null;
    }
    if (controllerHookProcess) {
      try {
        controllerHookProcess.kill();
      } catch (e) {}
      controllerHookProcess = null;
    }
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

// ================= IPC HANDLERS =================

// Window controls
ipcMain.handle('close-overlay', () => {
  hideOverlayWindow();
  return true;
});

ipcMain.handle('show-main-window', () => {
  hideOverlayWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  return true;
});

ipcMain.on('sync-open-add-sound', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('open-add-sound-modal');
  }
});

ipcMain.on('request-sync-from-main', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('request-overlay-sync');
  }
});

// Inter-window synchronizers (Main App <-> Mini Overlay HUD)
ipcMain.on('sync-trigger-sound', (_event, soundId) => {
  // If overlay requested play, trigger on main window (where the audio engine owns the hardware audioContext)
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('hotkey-triggered', soundId);
  }
});

ipcMain.on('sync-stop-all', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('panic-hotkey-triggered');
  }
});

ipcMain.on('sync-trigger-clip', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('trigger-record-clip');
  }
});

ipcMain.on('sync-trigger-video-clip', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('trigger-video-clip');
  }
});

ipcMain.on('sync-active-sounds', (_event, activeIds) => {
  // Broadcast active playing sounds to overlay window & connected mobile clients
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('active-sounds-updated', activeIds);
  }
  remoteServer.updateActiveSounds(activeIds);
});

ipcMain.on('sync-progress-map', (_event, progressMap) => {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('progress-map-updated', progressMap);
  }
  remoteServer.updateProgressMap(progressMap);
});

ipcMain.on('sync-paused-sounds', (_event, pausedIds) => {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('paused-sounds-updated', pausedIds);
  }
  remoteServer.updatePausedSounds(pausedIds);
});

ipcMain.on('sync-active-playbacks', (_event, playbacks) => {
  remoteServer.updateActivePlaybacks(playbacks);
});

ipcMain.on('record-desktop-activity', (_event, evt) => {
  remoteServer.recordDesktopActivity(evt);
});

ipcMain.on('sync-sounds-updated', (event, sounds) => {
  // Pure in-memory inter-window bridge: do NOT write to disk on sync events.
  // Disk persistence is strictly handled by the 'save-sounds' IPC handler.
  if (Array.isArray(sounds)) {
    latestSoundsCache = sounds;
    remoteServer.updateSounds(sounds);
  }
  if (overlayWindow && !overlayWindow.isDestroyed() && event.sender !== overlayWindow.webContents) {
    overlayWindow.webContents.send('sounds-updated', sounds);
  }
  if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) {
    mainWindow.webContents.send('sounds-updated', sounds);
  }
});

ipcMain.on('sync-sound-volume-live', (_event, { soundId, volume }) => {
  if (Array.isArray(latestSoundsCache)) {
    latestSoundsCache = latestSoundsCache.map((s) => (s.id === soundId ? { ...s, volume } : s));
    remoteServer.updateSounds(latestSoundsCache);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-sound-volume-updated', { soundId, volume });
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('live-sound-volume-updated', { soundId, volume });
  }
});

ipcMain.on('sync-sound-speed-live', (_event, { soundId, speed }) => {
  if (Array.isArray(latestSoundsCache)) {
    latestSoundsCache = latestSoundsCache.map((s) => (s.id === soundId ? { ...s, speed } : s));
    remoteServer.updateSounds(latestSoundsCache);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-sound-speed-updated', { soundId, speed });
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('live-sound-speed-updated', { soundId, speed });
  }
});

ipcMain.on('sync-sound-pitch-live', (_event, { soundId, pitch }) => {
  if (Array.isArray(latestSoundsCache)) {
    latestSoundsCache = latestSoundsCache.map((s) => (s.id === soundId ? { ...s, pitch } : s));
    remoteServer.updateSounds(latestSoundsCache);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-sound-pitch-updated', { soundId, pitch });
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('live-sound-pitch-updated', { soundId, pitch });
  }
});

ipcMain.on('sync-recording-clip', (_event, isRecording) => {
  remoteServer.updateRecordingClip(!!isRecording);
});

ipcMain.on('sync-seek-sound', (_event, { soundId, progress }) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-seek-sound', { soundId, progress });
  }
});

ipcMain.on('sync-skip-sound', (_event, { soundId, deltaSeconds }) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-skip-sound', { soundId, deltaSeconds });
  }
});

ipcMain.on('sync-toggle-pause-sound', (_event, soundId) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-toggle-pause-sound', soundId);
  }
});

ipcMain.on('sync-play-playlist', (_event, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('remote-play-playlist', payload);
  }
});

ipcMain.on('sync-queue-action', (_event, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('live-queue-action', payload);
  }
});

ipcMain.on('sync-queue-state', (_event, queueState) => {
  remoteServer.updateActiveQueue(queueState);
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('queue-state-updated', queueState);
  }
});

ipcMain.on('sync-playlists-updated', (event, playlists) => {
  if (!Array.isArray(playlists)) return;
  remoteServer.updatePlaylists(playlists);
  if (overlayWindow && !overlayWindow.isDestroyed() && event.sender !== overlayWindow.webContents) {
    overlayWindow.webContents.send('playlists-updated', playlists);
  }
  if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) {
    mainWindow.webContents.send('playlists-updated', playlists);
  }
});

function applyFrostedGlassSetting(_enabled) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      if (mainWindow.setBackgroundMaterial) {
        mainWindow.setBackgroundMaterial('none');
      }
      mainWindow.setBackgroundColor('#060608');
    } catch (e) {}
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    try {
      if (overlayWindow.setBackgroundMaterial) {
        overlayWindow.setBackgroundMaterial('none');
      }
      overlayWindow.setBackgroundColor('#060608');
    } catch (e) {}
  }
}

ipcMain.on('set-frosted-glass-enabled', (_event, enabled) => {
  applyFrostedGlassSetting(enabled !== false);
});

ipcMain.on('sync-settings-changed', (event, newSettings) => {
  try {
    storageManager.saveSettings(newSettings);
    if (typeof newSettings.enableFrostedGlass === 'boolean') {
      applyFrostedGlassSetting(newSettings.enableFrostedGlass);
    }
    remoteServer.applySettings(newSettings).catch(() => {});
  } catch (err) {
    console.error('Failed to save settings on sync:', err);
  }
  if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) {
    mainWindow.webContents.send('settings-sync', newSettings);
  }
  if (overlayWindow && !overlayWindow.isDestroyed() && event.sender !== overlayWindow.webContents) {
    overlayWindow.webContents.send('settings-sync', newSettings);
  }
});

ipcMain.handle('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.handle('window-close', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.handle('window-is-maximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

ipcMain.handle('open-external', (_event, url) => {
  shell.openExternal(url);
});

// Provide Desktop Screen & Audio Loopback source ID for screen video recording
ipcMain.handle('get-desktop-audio-source', async () => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    });
    if (sources && sources.length > 0) {
      return sources[0].id;
    }
  } catch (err) {
    console.warn('[desktopCapturer] Failed to get screen sources for audio loopback:', err);
  }
  return null;
});

ipcMain.handle('get-desktop-screen-sources', async () => {
  try {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 0, height: 0 },
      fetchWindowIcons: false,
    });
    return sources.map(s => ({ id: s.id, name: s.name, display_id: s.display_id }));
  } catch (err) {
    console.warn('[desktopCapturer] Failed to get screen sources:', err);
    return [];
  }
});

// Storage handlers
ipcMain.handle('load-sounds', async () => {
  const loaded = storageManager.loadSounds();
  latestSoundsCache = loaded;
  remoteServer.updateSounds(loaded);
  return loaded;
});

ipcMain.handle('save-sounds', async (_event, sounds) => {
  latestSoundsCache = sounds;
  storageManager.saveSounds(sounds);
  remoteServer.updateSounds(sounds);
  return true;
});

ipcMain.handle('load-playlists', async () => {
  const loaded = storageManager.loadPlaylists();
  remoteServer.updatePlaylists(loaded);
  return loaded;
});

ipcMain.handle('copy-audio-to-playlists', async (_event, payload) => {
  if (typeof payload === 'string') {
    return storageManager.copyTrackToPlaylistsDir(payload);
  }
  return storageManager.copyTrackToPlaylistsDir(payload?.audioPath, payload?.playlistName);
});

ipcMain.handle('save-playlists', async (event, playlists) => {
  storageManager.savePlaylists(playlists);
  remoteServer.updatePlaylists(playlists);
  if (overlayWindow && !overlayWindow.isDestroyed() && event.sender !== overlayWindow.webContents) {
    overlayWindow.webContents.send('playlists-updated', playlists);
  }
  if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) {
    mainWindow.webContents.send('playlists-updated', playlists);
  }
  return true;
});

ipcMain.handle('open-sound-settings', () => {
  shell.openExternal('ms-settings:sound');
});

ipcMain.handle('open-sounds-directory', () => {
  try {
    const dir = storageManager.audioDir;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return true;
  } catch (err) {
    console.error('Failed to open sounds directory:', err);
    return false;
  }
});

ipcMain.handle('open-deleted-directory', () => {
  try {
    const dir = storageManager.recycleDir;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return true;
  } catch (err) {
    console.error('Failed to open deleted directory:', err);
    return false;
  }
});

ipcMain.handle('load-deleted-sounds', async () => {
  return storageManager.loadDeletedSounds();
});

ipcMain.handle('move-to-deleted', async (_event, sound) => {
  return storageManager.moveToDeleted(sound);
});

ipcMain.handle('restore-deleted-sound', async (_event, soundId) => {
  return storageManager.restoreDeletedSound(soundId);
});

ipcMain.handle('permanently-delete-sound', async (_event, soundId) => {
  return storageManager.permanentlyDeleteSound(soundId);
});

// Export Backup (Packages all audio files + video clips + settings into a .prism zip archive)
ipcMain.handle('export-soundboard-backup', async (event, liveSounds, liveClips) => {
  try {
    const defaultName = `prism-soundboard-backup-${new Date().toISOString().slice(0, 10)}.prism`;
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Soundboard Backup',
      defaultPath: path.join(app.getPath('downloads'), defaultName),
      filters: [{ name: 'PRISM Backup (*.prism)', extensions: ['prism'] }],
    });

    if (canceled || !filePath) return false;

    return await storageManager.exportBackup(filePath, liveSounds, liveClips, (progress) => {
      if (event.sender && !event.sender.isDestroyed()) {
        event.sender.send('backup-progress', progress);
      }
    });
  } catch (err) {
    console.error('Export backup failed:', err);
    return false;
  }
});

// Import Backup (Extracts media files, restores sounds, videoClips & settings from .prism)
ipcMain.handle('import-soundboard-backup', async (event) => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Soundboard Backup',
      filters: [
        { name: 'Prism Soundboard Backup (*.prism)', extensions: ['prism'] },
        { name: 'Legacy Backup (*.json)', extensions: ['json'] },
      ],
      properties: ['openFile'],
    });

    if (canceled || !filePaths || filePaths.length === 0) return null;

    const res = await storageManager.importBackup(filePaths[0], (progress) => {
      if (event.sender && !event.sender.isDestroyed()) {
        event.sender.send('backup-progress', progress);
      }
    });

    if (res) {
      // Re-register global hotkeys cleanly from imported sounds & settings
      registeredHotkeys.clear();
      if (Array.isArray(res.sounds)) {
        for (const s of res.sounds) {
          if (s && s.hotkey && s.id) {
            const norm = normalizeKey(s.hotkey);
            if (norm) registeredHotkeys.set(norm, s.id);
          }
        }
      }

      if (res.settings) {
        if (res.settings.panicHotkey) panicHotkey = res.settings.panicHotkey;
        if (typeof res.settings.playlistPanicHotkey === 'string') {
          playlistPanicHotkey = res.settings.playlistPanicHotkey;
        }
        if (res.settings.repeatLastHotkey) repeatLastHotkey = res.settings.repeatLastHotkey;
        if (res.settings.overlayHotkey) overlayHotkey = res.settings.overlayHotkey;
        if (res.settings.recordHotkey) recordHotkey = res.settings.recordHotkey;
        if (res.settings.videoClipHotkey) videoClipHotkey = res.settings.videoClipHotkey;
        if (typeof res.settings.enableFrostedGlass === 'boolean') {
          applyFrostedGlassSetting(res.settings.enableFrostedGlass);
        }
      }

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sounds-updated', res.sounds);
        if (res.videoClips) mainWindow.webContents.send('video-clips-updated', res.videoClips);
        if (res.deletedSounds) mainWindow.webContents.send('deleted-sounds-updated', res.deletedSounds);
        if (res.settings) mainWindow.webContents.send('settings-sync', res.settings);
      }
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('sounds-updated', res.sounds);
        if (res.videoClips) overlayWindow.webContents.send('video-clips-updated', res.videoClips);
        if (res.deletedSounds) overlayWindow.webContents.send('deleted-sounds-updated', res.deletedSounds);
        if (res.settings) overlayWindow.webContents.send('settings-sync', res.settings);
      }
      if (Array.isArray(res.sounds)) {
        latestSoundsCache = res.sounds;
        remoteServer.updateSounds(res.sounds);
      }
      if (res.videoClips) remoteServer.updateVideoClips(res.videoClips);
      if (res.settings) remoteServer.applySettings(res.settings).catch(() => {});
    }
    return res;
  } catch (err) {
    console.error('Import backup failed:', err);
    return null;
  }
});

ipcMain.handle('reset-all-app-data', async () => {
  try {
    const success = storageManager.resetAllAppData();
    if (success) {
      latestSoundsCache = [];
      remoteServer.updateSounds([]);
      remoteServer.updateVideoClips([]);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sounds-updated', []);
        mainWindow.webContents.send('video-clips-updated', []);
      }
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('sounds-updated', []);
        overlayWindow.webContents.send('video-clips-updated', []);
      }
    }
    return success;
  } catch (err) {
    console.error('Factory reset failed:', err);
    return false;
  }
});

ipcMain.handle('check-virtual-driver-installed', async () => {
  return new Promise((resolve) => {
    // Check multiple indicators: Registry uninstall entry, active audio devices, or driver inf presence
    const psCheck = `
      $reg1 = Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VB:VBCABLE {87459874-1236-4469}'
      $reg2 = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*VB-Audio*' -or $_.DisplayName -like '*CABLE*' }).Count -gt 0
      $dev = (Get-CimInstance Win32_SoundDevice -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*VB-Audio*' -or $_.Name -like '*CABLE*' }).Count -gt 0
      if ($reg1 -or $reg2 -or $dev) { Write-Output 'INSTALLED' } else { Write-Output 'NOT_INSTALLED' }
    `.replace(/\r?\n\s*/g, ' ');

    try {
      const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCheck], { windowsHide: true });
      let output = '';
      ps.stdout.on('data', (d) => {
        output += d.toString();
      });
      ps.on('close', (code) => {
        resolve(output.includes('INSTALLED'));
      });
      ps.on('error', () => {
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
});

ipcMain.handle('install-virtual-driver', async () => {
  const candidatePaths = [
    path.join(__dirname, '../driver/vbcable/VBCABLE_Setup_x64.exe'),
    path.join(process.resourcesPath || '', 'driver/vbcable/VBCABLE_Setup_x64.exe'),
    path.join(app.getAppPath(), 'driver/vbcable/VBCABLE_Setup_x64.exe'),
  ];
  const setupPath = candidatePaths.find((p) => fs.existsSync(p));
  if (setupPath) {
    const psCommand = `Start-Process -FilePath "${setupPath}" -Verb RunAs`;
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCommand]);
    return true;
  }
  return false;
});

ipcMain.handle('load-settings', async () => {
  try {
    const loaded = storageManager.loadSettings();
    if (loaded.panicHotkey) panicHotkey = loaded.panicHotkey;
    if (typeof loaded.playlistPanicHotkey === 'string') {
      playlistPanicHotkey = loaded.playlistPanicHotkey;
    }
    if (loaded.repeatLastHotkey) repeatLastHotkey = loaded.repeatLastHotkey;
    if (loaded.overlayHotkey) overlayHotkey = loaded.overlayHotkey;
    if (loaded.recordHotkey) recordHotkey = loaded.recordHotkey;
    return loaded;
  } catch (err) {
    console.error('Failed to load settings:', err);
    return storageManager.loadSettings();
  }
});

ipcMain.handle('save-settings', async (_event, settings) => {
  try {
    storageManager.saveSettings(settings);
    if (typeof settings.enableFrostedGlass === 'boolean') {
      applyFrostedGlassSetting(settings.enableFrostedGlass);
    }
    if (settings.panicHotkey) {
      panicHotkey = settings.panicHotkey;
    }
    if (typeof settings.playlistPanicHotkey === 'string') {
      playlistPanicHotkey = settings.playlistPanicHotkey;
    }
    if (settings.repeatLastHotkey) {
      repeatLastHotkey = settings.repeatLastHotkey;
    }
    if (settings.overlayHotkey) {
      overlayHotkey = settings.overlayHotkey;
    }
    if (settings.recordHotkey) {
      recordHotkey = settings.recordHotkey;
    }
    if (settings.videoClipHotkey) {
      videoClipHotkey = settings.videoClipHotkey;
    }
    if (settings.videoClipDuration) {
      replayEngine.setDuration(settings.videoClipDuration);
    }
    if (settings.videoClipFps || settings.videoClipResolution) {
      replayEngine.setCaptureQuality({
        fps: settings.videoClipFps,
        resolution: settings.videoClipResolution,
      });
    }

    // Configure Windows login auto-start (Start on Boot)
    try {
      if (typeof settings.startOnBoot === 'boolean') {
        const appFolder = path.dirname(process.execPath);
        const updateExe = path.resolve(appFolder, '..', 'Update.exe');
        const exeName = path.basename(process.execPath);

        app.setLoginItemSettings({
          openAtLogin: settings.startOnBoot,
          path: updateExe.includes('Update.exe') && fs.existsSync(updateExe) ? updateExe : process.execPath,
          args: [
            ...(updateExe.includes('Update.exe') && fs.existsSync(updateExe) ? ['--processStart', `"${exeName}"`] : []),
            ...(settings.startInTray ? ['--hidden'] : []),
          ],
        });
      }
    } catch (bootErr) {
      console.warn('Failed to set login item settings:', bootErr);
    }

    // Broadcast saved settings across all active windows so HUD and main window stay in lockstep
    if (mainWindow && !mainWindow.isDestroyed() && _event.sender !== mainWindow.webContents) {
      mainWindow.webContents.send('settings-sync', settings);
    }
    if (overlayWindow && !overlayWindow.isDestroyed() && _event.sender !== overlayWindow.webContents) {
      overlayWindow.webContents.send('settings-sync', settings);
    }
    if (settings.remoteControlEnabled === false && tunnelManager.getStatus().active) {
      tunnelManager.stop();
    }
    remoteServer.applySettings(settings).catch(() => {});

    return true;
  } catch (err) {
    console.error('Failed to save settings:', err);
    return false;
  }
});

function parseYtDlpEntries(output, defaultChannel = 'YouTube', fallbackUrl = '') {
  const results = [];
  const lines = (output || '').split('\n');

  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line);
      const sec = item.duration || 0;
      const mins = Math.floor(sec / 60);
      const secs = Math.floor(sec % 60);
      const durationStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

      let thumb = item.thumbnail || '';
      if (!thumb && item.thumbnails && item.thumbnails.length > 0) {
        thumb = item.thumbnails[item.thumbnails.length - 1].url;
      } else if (!thumb && item.id && defaultChannel === 'YouTube') {
        thumb = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
      }

      const itemUrl =
        item.webpage_url ||
        (item.url && String(item.url).startsWith('http') ? item.url : '') ||
        (item.id && defaultChannel === 'YouTube' ? `https://www.youtube.com/watch?v=${item.id}` : fallbackUrl);

      if (!itemUrl) continue;

      results.push({
        id: item.id || `yt_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        title: item.title || 'Unknown Title',
        channel: item.channel || item.uploader || defaultChannel,
        duration: item.duration_string || durationStr,
        durationSec: sec,
        thumbnail: thumb,
        url: itemUrl,
      });
    } catch (err) {}
  }
  return results;
}

function performYouTubeSearch(query) {
  return new Promise((resolve) => {
    if (!query || !query.trim()) {
      return resolve([]);
    }

    const ytDlp = getYtDlpPath();
    const isUrl = query.startsWith('http://') || query.startsWith('https://');
    const searchTarget = isUrl ? query : `ytsearch10:${query}`;

    const args = [
      searchTarget,
      '--flat-playlist',
      '--dump-json',
      '--no-playlist',
      '--ignore-errors',
    ];

    const child = spawn(ytDlp, args, { windowsHide: true });
    let output = '';

    child.stdout.on('data', (data) => {
      output += data.toString();
    });

    child.on('close', () => {
      resolve(parseYtDlpEntries(output, 'YouTube', query));
    });

    child.on('error', (err) => {
      console.error('yt-dlp search error:', err);
      resolve([]);
    });
  });
}

function performTrendingYouTube() {
  return new Promise((resolve) => {
    const ytDlp = getYtDlpPath();
    const trendingSource = 'https://www.youtube.com/playlist?list=PLDIoUOhQQPlXr63I_vwF9GD8sAKh77dWU';

    const args = [
      trendingSource,
      '--flat-playlist',
      '--dump-json',
      '--playlist-end',
      '15',
      '--ignore-errors',
    ];

    const child = spawn(ytDlp, args, { windowsHide: true });
    let output = '';

    child.stdout.on('data', (data) => {
      output += data.toString();
    });

    child.on('close', () => {
      const results = [];
      const lines = output.split('\n');

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line);
          const sec = item.duration || 0;
          const mins = Math.floor(sec / 60);
          const secs = Math.floor(sec % 60);
          const durationStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

          let thumb = '';
          if (item.thumbnails && item.thumbnails.length > 0) {
            thumb = item.thumbnails[item.thumbnails.length - 1].url;
          } else if (item.id) {
            thumb = `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
          }

          results.push({
            id: item.id || `yt_${Date.now()}_${Math.random().toString(36).substring(7)}`,
            title: item.title || 'Unknown Title',
            channel: item.channel || item.uploader || 'YouTube Music',
            duration: item.duration_string || durationStr,
            durationSec: sec,
            thumbnail: thumb,
            url: item.url || item.webpage_url || (item.id ? `https://www.youtube.com/watch?v=${item.id}` : ''),
          });
        } catch (err) {}
      }

      if (results.length > 0) {
        return resolve(results);
      }

      const fallbackTarget = 'ytsearch12:top music hits official audio';
      execFile(ytDlp, [fallbackTarget, '--flat-playlist', '--dump-json', '--no-playlist', '--ignore-errors'], { windowsHide: true }, (_err, fallbackOut) => {
        if (!fallbackOut) return resolve([]);
        const fbResults = [];
        for (const l of fallbackOut.split('\n')) {
          if (!l.trim()) continue;
          try {
            const it = JSON.parse(l);
            const sec = it.duration || 0;
            const mins = Math.floor(sec / 60);
            const secs = Math.floor(sec % 60);
            const durationStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

            let thumb = '';
            if (it.thumbnails && it.thumbnails.length > 0) {
              thumb = it.thumbnails[it.thumbnails.length - 1].url;
            } else if (it.id) {
              thumb = `https://i.ytimg.com/vi/${it.id}/hqdefault.jpg`;
            }

            fbResults.push({
              id: it.id || `yt_${Date.now()}_${Math.random().toString(36).substring(7)}`,
              title: it.title || 'Unknown Title',
              channel: it.channel || it.uploader || 'YouTube',
              duration: it.duration_string || durationStr,
              durationSec: sec,
              thumbnail: thumb,
              url: it.url || it.webpage_url || (it.id ? `https://www.youtube.com/watch?v=${it.id}` : ''),
            });
          } catch (e) {}
        }
        resolve(fbResults);
      });
    });

    child.on('error', (err) => {
      console.error('yt-dlp trending error:', err);
      resolve([]);
    });
  });
}

// Locate YouTube cookies file stored in Prism userData
function getYouTubeCookiesPath() {
  return path.join(app.getPath('userData'), 'youtube_cookies.txt');
}

function hasValidYouTubeCookies() {
  try {
    const p = getYouTubeCookiesPath();
    if (!fs.existsSync(p)) return false;
    const content = fs.readFileSync(p, 'utf8');
    return (
      content.length > 64 &&
      /(youtube\.com|google\.com)/i.test(content) &&
      /\b(SAPISID|__Secure-1PSID|__Secure-3PSID|LOGIN_INFO|SID)\b/.test(content)
    );
  } catch (e) {
    return false;
  }
}

let cachedYtJsRuntime = undefined;
function detectYtJsRuntime() {
  if (cachedYtJsRuntime !== undefined) return cachedYtJsRuntime;
  for (const candidate of ['deno', 'node']) {
    try {
      const res = spawnSync(candidate, ['--version'], { windowsHide: true, timeout: 2500 });
      if (res && res.status === 0) {
        cachedYtJsRuntime = candidate;
        return cachedYtJsRuntime;
      }
    } catch (e) {}
  }
  cachedYtJsRuntime = null;
  return null;
}

function buildYtDlpExtraArgs() {
  const extra = [];
  const jsRuntime = detectYtJsRuntime();
  if (jsRuntime) {
    extra.push('--js-runtimes', jsRuntime);
  }
  const ffmpeg = getFfmpegPath();
  if (ffmpeg && ffmpeg !== 'ffmpeg' && fs.existsSync(ffmpeg)) {
    extra.push('--ffmpeg-location', path.dirname(ffmpeg));
  }
  const cookiesPath = getYouTubeCookiesPath();
  if (fs.existsSync(cookiesPath)) {
    try {
      if (fs.statSync(cookiesPath).size > 64) {
        extra.push('--cookies', cookiesPath);
      }
    } catch (e) {}
  }
  return extra;
}

async function exportYouTubeSessionCookies(ytSession) {
  const allCookies = await ytSession.cookies.get({});
  const ytCookies = allCookies.filter((c) => {
    const d = (c.domain || '').toLowerCase();
    return (
      d.endsWith('youtube.com') ||
      d.endsWith('google.com') ||
      d.endsWith('youtu.be') ||
      d.endsWith('googlevideo.com')
    );
  });
  const hasAuth = ytCookies.some((c) =>
    ['SAPISID', '__Secure-1PSID', '__Secure-3PSID', 'LOGIN_INFO', 'SID'].includes(c.name)
  );
  if (!hasAuth) return false;

  const lines = ['# Netscape HTTP Cookie File', '# Generated by Prism Soundboard'];
  for (const c of ytCookies) {
    const hostOnly = !!c.hostOnly;
    let domain = c.domain || '';
    if (!hostOnly && !domain.startsWith('.')) domain = `.${domain}`;
    const includeSubdomains = domain.startsWith('.') ? 'TRUE' : 'FALSE';
    const cookiePath = c.path || '/';
    const secure = c.secure ? 'TRUE' : 'FALSE';
    const expiry = c.expirationDate ? Math.floor(c.expirationDate) : 0;
    lines.push([domain, includeSubdomains, cookiePath, secure, expiry, c.name, c.value].join('\t'));
  }
  const cookiesPath = getYouTubeCookiesPath();
  fs.mkdirSync(path.dirname(cookiesPath), { recursive: true });
  fs.writeFileSync(cookiesPath, lines.join('\n') + '\n', 'utf8');
  return true;
}

function broadcastYouTubeDownloadProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('youtube-download-progress', payload);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('youtube-download-progress', payload);
  }
}

const previewUrlCache = new Map(); // url -> { streamUrl, ts }
const PREVIEW_CACHE_TTL_MS = 30 * 60 * 1000;

const activeYouTubeDownloads = new Map();

function killChildProcessTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    }
    child.kill('SIGKILL');
  } catch (e) {}
}

function performDownloadYouTubeAudio(url, customTitle, opts = {}) {
  return new Promise((resolve, reject) => {
    ensureStorageDirectories();
    const outDir = opts && opts.targetDir ? opts.targetDir : AUDIO_DIR;
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }
    const ytDlp = getYtDlpPath();
    const ffmpeg = getFfmpegPath();
    const hasFfmpeg = ffmpeg && ffmpeg !== 'ffmpeg' && fs.existsSync(ffmpeg);
    const fileId = `yt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const outputTemplate = path.join(outDir, `${fileId}.%(ext)s`);

    broadcastYouTubeDownloadProgress({ url, title: customTitle || '', percent: 0, stage: 'starting' });

    const args = [];
    const jsRuntime = detectYtJsRuntime();
    if (jsRuntime) args.push('--js-runtimes', jsRuntime);
    if (hasFfmpeg) args.push('--ffmpeg-location', path.dirname(ffmpeg));
    args.push(
      '--no-cookies',
      '--extractor-args', 'youtube:player_client=web_embedded',
      '-f', 'bestaudio[ext=m4a][protocol=https]/bestaudio[protocol=https]/best[protocol=https]/bestaudio/best',
      '--retries', '3',
      '--fragment-retries', '3',
      '--retry-sleep', '1',
      '--progress',
      '--newline',
      '--progress-template', 'download:PRISM_DL:%(progress.downloaded_bytes)s/%(progress.total_bytes)s/%(progress.total_bytes_estimate)s/%(progress._percent_str)s'
    );
    if (hasFfmpeg) {
      args.push('-x', '--audio-format', 'm4a');
    }
    args.push(
      '--no-playlist',
      '--no-check-certificates',
      '-o', outputTemplate,
      '--no-simulate',
      '--print-json',
      url
    );

    const child = spawn(ytDlp, args, {
      windowsHide: true,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    const dlEntry = { child, cancelled: false, fileId };
    activeYouTubeDownloads.set(url, dlEntry);
    let jsonOutput = '';
    let stderr = '';
    let stdoutCarry = '';
    let stderrCarry = '';
    let lastPercent = 0;

    const processLine = (line) => {
      if (!line) return;
      const tpl = line.match(/PRISM_DL:([^/\r\n]*)\/([^/\r\n]*)\/([^/\r\n]*)\/([^\r\n]*)/i);
      let pct = NaN;
      if (tpl) {
        const downloaded = parseFloat(tpl[1]);
        const realTotal = parseFloat(tpl[2]);
        const estTotal = parseFloat(tpl[3]);
        const total = isFinite(realTotal) && realTotal > 0 ? realTotal : estTotal;
        if (isFinite(downloaded) && isFinite(total) && total >= 262144) {
          pct = (downloaded / total) * 100;
        }
      } else {
        const m = line.match(/\[download\]\s+([0-9.]+)\s*%/i);
        if (m) pct = parseFloat(m[1]);
      }

      if (isFinite(pct)) {
        const clamped = Math.max(0, Math.min(99, pct));
        if (Math.abs(clamped - lastPercent) >= 0.5 && (clamped >= lastPercent || clamped < 95)) {
          lastPercent = clamped;
          broadcastYouTubeDownloadProgress({ url, title: customTitle || '', percent: clamped, stage: 'downloading' });
        }
      } else if (/\[ExtractAudio\]|Deleting original file|\[Merger\]/i.test(line)) {
        lastPercent = 99;
        broadcastYouTubeDownloadProgress({ url, title: customTitle || '', percent: 99, stage: 'processing' });
      }
    };

    const handleProgressChunk = (chunk, isStderr) => {
      const text = (isStderr ? stderrCarry : stdoutCarry) + chunk.toString();
      const lines = text.split(/\r?\n|\r/);
      const carry = lines.pop() || '';
      if (isStderr) stderrCarry = carry;
      else stdoutCarry = carry;
      for (const line of lines) {
        processLine(line);
      }
    };

    child.stdout.on('data', (d) => {
      const str = d.toString();
      jsonOutput += str;
      handleProgressChunk(str, false);
    });

    child.stderr.on('data', (d) => {
      const str = d.toString();
      stderr += str;
      handleProgressChunk(str, true);
    });

    child.on('close', async (code) => {
      if (activeYouTubeDownloads.get(url) === dlEntry) {
        activeYouTubeDownloads.delete(url);
      }
      if (dlEntry.cancelled) {
        try {
          const files = fs.readdirSync(outDir);
          for (const f of files) {
            if (f.startsWith(fileId)) {
              fs.unlinkSync(path.join(outDir, f));
            }
          }
        } catch (e) {}
        broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
        return reject(new Error('Download cancelled'));
      }
      if (code !== 0) {
        try {
          const leftover = fs.readdirSync(outDir);
          for (const f of leftover) {
            if (f.startsWith(fileId)) {
              fs.unlinkSync(path.join(outDir, f));
            }
          }
        } catch (e) {}
        console.error('yt-dlp download failed:', stderr);
        broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
        const errLine = stderr
          .split('\n')
          .map((l) => l.trim())
          .find((l) => l.startsWith('ERROR:'));
        return reject(
          new Error(errLine ? errLine.replace(/^ERROR:\s*/, '') : 'Failed to download audio from YouTube.')
        );
      }

      try {
        let meta = {};
        const lines = jsonOutput.split('\n');
        for (const line of lines) {
          if (line.trim().startsWith('{')) {
            try {
              meta = JSON.parse(line);
              break;
            } catch (e) {}
          }
        }

        const files = fs.readdirSync(outDir).filter((f) => f.startsWith(fileId));
        if (files.length === 0) {
          broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
          return reject(new Error('Audio file not found after download.'));
        }

        const audioFilePath = path.join(outDir, files[0]);
        const stat = fs.statSync(audioFilePath);
        if (!stat || stat.size === 0) {
          broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
          return reject(new Error('Downloaded audio file was empty.'));
        }

        let thumbUrl = meta.thumbnail || (meta.thumbnails && meta.thumbnails.length ? meta.thumbnails[meta.thumbnails.length - 1].url : '');

        broadcastYouTubeDownloadProgress({ url, percent: 100, stage: 'done' });

        resolve({
          filePath: audioFilePath,
          audioData: '',
          thumbnail: thumbUrl,
          duration: meta.duration || 0,
          title: customTitle || meta.title || 'Downloaded Sound',
          author: meta.channel || meta.uploader || 'YouTube',
        });
      } catch (err) {
        console.error('Error processing downloaded audio:', err);
        broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
        reject(err);
      }
    });

    child.on('error', (err) => {
      broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
      reject(err);
    });
  });
}

// YouTube In-App Search
ipcMain.handle('search-youtube', async (_event, query) => {
  return performYouTubeSearch(query);
});

// YouTube Trending Music Fetcher (Pulls real trending music from YouTube's Top Songs chart)
ipcMain.handle('get-trending-music', async () => {
  return performTrendingYouTube();
});

// YouTube Audio Preview (cached instant stream URL via cookie-free web_embedded)
ipcMain.handle('get-youtube-preview-url', async (_event, url) => {
  const cached = previewUrlCache.get(url);
  if (cached && Date.now() - cached.ts < PREVIEW_CACHE_TTL_MS) {
    return cached.streamUrl;
  }

  return new Promise((resolve) => {
    const ytDlp = getYtDlpPath();
    const args = [];
    const jsRuntime = detectYtJsRuntime();
    if (jsRuntime) args.push('--js-runtimes', jsRuntime);
    args.push(
      '--no-cookies',
      '--no-warnings',
      '--extractor-args', 'youtube:player_client=web_embedded',
      '-g',
      '-f', 'bestaudio[ext=m4a]/bestaudio/18/best',
      '--no-playlist',
      '--no-check-certificates',
      url
    );

    execFile(ytDlp, args, { windowsHide: true }, (error, stdout) => {
      if (error || !stdout) {
        return resolve(null);
      }
      const streamUrl = stdout.trim().split('\n')[0];
      if (streamUrl) {
        previewUrlCache.set(url, { streamUrl, ts: Date.now() });
      }
      resolve(streamUrl || null);
    });
  });
});

async function fetchSpotifyPlaylistTracks(spotifyUrl) {
  const m = spotifyUrl.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(playlist|album)\/([a-zA-Z0-9]+)/i);
  if (!m) {
    throw new Error('Invalid Spotify playlist or album URL.');
  }
  const kind = m[1].toLowerCase();
  const id = m[2];
  const embedUrl = `https://open.spotify.com/embed/${kind}/${id}`;
  const resp = await fetch(embedUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    },
  });
  if (!resp.ok) {
    throw new Error(`Could not load Spotify ${kind} (HTTP ${resp.status}). Make sure it is set to Public.`);
  }
  const html = await resp.text();
  const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextDataMatch) {
    throw new Error('Could not parse Spotify playlist data. Make sure the playlist is Public.');
  }
  const parsed = JSON.parse(nextDataMatch[1]);
  const entity = parsed?.props?.pageProps?.state?.data?.entity;
  const trackList = Array.isArray(entity?.trackList) ? entity.trackList : [];
  if (trackList.length === 0) {
    throw new Error('No tracks found in that Spotify link (is it private or empty?).');
  }

  const coverImage =
    entity?.coverArt?.sources?.[0]?.url ||
    entity?.visualIdentity?.image?.[0]?.url ||
    '';
  const title = (entity?.name || 'Spotify Playlist').trim();

  const entries = trackList.map((tr, idx) => {
    const rawTitle = String(tr?.title || 'Unknown Track').replace(/\u00A0/g, ' ').trim();
    const rawArtist = String(tr?.subtitle || '').replace(/\u00A0/g, ' ').trim();
    const durationSec = Math.max(0, Math.round((tr?.duration || 0) / 1000));
    const mins = Math.floor(durationSec / 60);
    const secs = durationSec % 60;
    const duration = durationSec > 0 ? `${mins}:${secs < 10 ? '0' : ''}${secs}` : '';
    const displayTitle = rawArtist ? `${rawArtist} - ${rawTitle}` : rawTitle;
    const searchQuery = rawArtist ? `${rawArtist} - ${rawTitle} audio` : `${rawTitle} audio`;
    return {
      id: tr?.uri || tr?.uid || `sp_${id}_${idx}`,
      title: displayTitle,
      channel: rawArtist || 'Spotify',
      duration,
      durationSec,
      thumbnail: coverImage,
      url: `ytsearch1:${searchQuery}`,
    };
  });

  return { title, coverImage, entries };
}

// YouTube & Spotify Playlist Bulk Fetcher
ipcMain.handle('fetch-youtube-playlist', async (_event, url) => {
  if (!url || typeof url !== 'string') return { title: 'Playlist', entries: [] };
  const trimmed = url.trim();
  if (/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(playlist|album)\//i.test(trimmed)) {
    return fetchSpotifyPlaylistTracks(trimmed);
  }
  return new Promise((resolve, reject) => {
    const ytDlp = getYtDlpPath();
    const args = [
      trimmed,
      '--flat-playlist',
      '--dump-json',
      '--playlist-end',
      '50',
      '--ignore-errors',
      '--no-check-certificates',
    ];
    const child = spawn(ytDlp, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', () => {
      let playlistTitle = 'YouTube Playlist';
      const lines = stdout.split('\n');
      for (const line of lines) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.playlist_title) {
            playlistTitle = obj.playlist_title;
            break;
          }
        } catch {}
      }
      const entries = parseYtDlpEntries(stdout, 'YouTube', '');
      if (entries.length === 0 && stderr) {
        return reject(new Error('Could not load tracks from that YouTube playlist URL.'));
      }
      resolve({ title: playlistTitle, entries });
    });
    child.on('error', (err) => reject(err));
  });
});

// YouTube Audio Download
ipcMain.handle('download-youtube-audio', async (_event, { url, title: customTitle, isPlaylist, playlistName }) => {
  return performDownloadYouTubeAudio(url, customTitle, {
    targetDir: isPlaylist
      ? storageManager.getPlaylistSubdir(playlistName || 'Playlist')
      : AUDIO_DIR,
  });
});

ipcMain.handle('cancel-youtube-download', async (_event, { url } = {}) => {
  if (url) {
    const entry = activeYouTubeDownloads.get(url);
    if (entry) {
      entry.cancelled = true;
      killChildProcessTree(entry.child);
      activeYouTubeDownloads.delete(url);
      broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
      return { success: true };
    }
    broadcastYouTubeDownloadProgress({ url, percent: 0, stage: 'error' });
    return { success: false };
  }
  for (const [dlUrl, entry] of activeYouTubeDownloads.entries()) {
    entry.cancelled = true;
    killChildProcessTree(entry.child);
    broadcastYouTubeDownloadProgress({ url: dlUrl, percent: 0, stage: 'error' });
  }
  activeYouTubeDownloads.clear();
  return { success: true };
});

// YouTube Account Authentication (stores user-signed-in cookies locally for yt-dlp)
ipcMain.handle('youtube-auth-status', async () => {
  return { signedIn: hasValidYouTubeCookies() };
});

ipcMain.handle('youtube-sign-in', async () => {
  return new Promise((resolve) => {
    const ytSession = session.fromPartition('persist:youtube_auth');
    const cleanChromeUA =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
    ytSession.setUserAgent(cleanChromeUA);

    const authWin = new BrowserWindow({
      width: 560,
      height: 700,
      title: 'Sign in to YouTube — PRISM',
      backgroundColor: '#0f0f0f',
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      autoHideMenuBar: true,
      webPreferences: {
        partition: 'persist:youtube_auth',
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    let settled = false;
    let checkTimer = null;

    const finish = async (shouldCloseWindow) => {
      if (settled) return;
      settled = true;
      if (checkTimer) {
        clearTimeout(checkTimer);
        checkTimer = null;
      }
      let signedIn = false;
      try {
        signedIn = await exportYouTubeSessionCookies(ytSession);
      } catch (e) {
        console.error('Failed to export YouTube cookies:', e);
      }
      if (shouldCloseWindow && !authWin.isDestroyed()) {
        authWin.close();
      }
      resolve({ signedIn });
    };

    const checkIfSignedIn = () => {
      if (settled || authWin.isDestroyed()) return;
      const currentUrl = authWin.webContents.getURL() || '';
      if (/^https:\/\/(www\.|m\.)?youtube\.com\/($|\?|feed|watch|shorts)/i.test(currentUrl)) {
        if (checkTimer) clearTimeout(checkTimer);
        checkTimer = setTimeout(async () => {
          if (settled || authWin.isDestroyed()) return;
          try {
            const ok = await exportYouTubeSessionCookies(ytSession);
            if (ok) {
              finish(true);
            }
          } catch (e) {}
        }, 900);
      }
    };

    authWin.webContents.on('did-navigate', checkIfSignedIn);
    authWin.webContents.on('did-finish-load', checkIfSignedIn);
    authWin.on('closed', () => {
      finish(false);
    });

    const loginUrl =
      'https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26hl%3Den%26next%3Dhttps%253A%252F%252Fwww.youtube.com%252F';
    authWin.loadURL(loginUrl, { userAgent: cleanChromeUA }).catch(() => {});
  });
});

ipcMain.handle('youtube-sign-out', async () => {
  try {
    const p = getYouTubeCookiesPath();
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch (e) {}
  try {
    const ytSession = session.fromPartition('persist:youtube_auth');
    await ytSession.clearStorageData();
  } catch (e) {}
  return { signedIn: false };
});

ipcMain.handle('youtube-import-cookies', async () => {
  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title: 'Select YouTube cookies.txt file',
    filters: [{ name: 'Cookies File', extensions: ['txt'] }],
    properties: ['openFile'],
  });
  if (result.canceled || !result.filePaths.length) {
    return { signedIn: hasValidYouTubeCookies(), canceled: true };
  }
  try {
    const content = fs.readFileSync(result.filePaths[0], 'utf8');
    const dest = getYouTubeCookiesPath();
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
    return { signedIn: hasValidYouTubeCookies() };
  } catch (e) {
    return { signedIn: hasValidYouTubeCookies(), error: e.message };
  }
});

// Process dropped or selected audio file paths into SoundItem imported format
ipcMain.handle('import-audio-filepaths', async (_event, filePaths) => {
  if (!Array.isArray(filePaths) || !filePaths.length) return [];
  const validExts = ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.webm'];
  const imported = [];

  for (const srcPath of filePaths) {
    try {
      if (!fs.existsSync(srcPath)) continue;
      const ext = path.extname(srcPath).toLowerCase();
      if (!validExts.includes(ext)) continue;

      const fileName = path.basename(srcPath);
      const baseName = path.basename(srcPath, ext);
      const destPath = path.join(AUDIO_DIR, `${Date.now()}_${fileName}`);
      fs.copyFileSync(srcPath, destPath);

      imported.push({
        name: baseName,
        filePath: destPath,
        audioData: '',
        duration: 0,
      });
    } catch (err) {
      console.error('Error importing dropped audio file:', err);
    }
  }

  return imported;
});

// Save in-app recorded audio clip directly to soundboard library
ipcMain.handle('save-recorded-audio', async (_event, { base64, duration, title }) => {
  try {
    ensureStorageDirectories();
    // Detect MIME type and extension from data URL header (supports codec params like audio/webm;codecs=opus;base64,)
    const headerEnd = base64.indexOf(';base64,');
    const header = headerEnd !== -1 ? base64.slice(0, headerEnd).toLowerCase() : '';
    let ext = 'wav';
    if (header.includes('webm')) {
      ext = 'webm';
    } else if (header.includes('ogg')) {
      ext = 'ogg';
    } else if (header.includes('wav')) {
      ext = 'wav';
    }

    const fileName = `clip_${Date.now()}.${ext}`;
    const destPath = path.join(AUDIO_DIR, fileName);

    // Strip base64 data header cleanly even when codec parameters are present
    const cleanBase64 =
      headerEnd !== -1
        ? base64.substring(headerEnd + ';base64,'.length)
        : base64.includes(',')
        ? base64.substring(base64.lastIndexOf(',') + 1)
        : base64;
    const buffer = Buffer.from(cleanBase64, 'base64');
    fs.writeFileSync(destPath, buffer);

    const savedTitle = title || `Recorded Clip ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    remoteServer.broadcastToast(`Saved audio clip: ${savedTitle}`, 'success');
    // Return empty audioData since filePath is saved on disk (avoids multi-MB base64 IPC & RAM bloat)
    return {
      filePath: destPath,
      audioData: '',
      duration: duration || 0,
      title: savedTitle,
    };
  } catch (err) {
    console.error('Error saving recorded audio:', err);
    throw err;
  }
});

// Local file selection
ipcMain.handle('select-audio-files', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Sound Files',
    filters: [
      { name: 'Audio Files', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'] },
    ],
    properties: ['openFile', 'multiSelections'],
  });

  if (result.canceled || !result.filePaths.length) {
    return [];
  }

  const imported = [];
  for (const srcPath of result.filePaths) {
    try {
      const fileName = path.basename(srcPath);
      const ext = path.extname(srcPath);
      const baseName = path.basename(srcPath, ext);
      const destPath = path.join(AUDIO_DIR, `${Date.now()}_${fileName}`);
      fs.copyFileSync(srcPath, destPath);

      imported.push({
        name: baseName,
        filePath: destPath,
        audioData: '',
        duration: 0,
      });
    } catch (err) {
      console.error('Error importing audio file:', err);
    }
  }

  return imported;
});

// Local image selection
ipcMain.handle('select-image-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Artwork Image',
    filters: [
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'ico'] },
    ],
    properties: ['openFile'],
  });

  if (result.canceled || !result.filePaths.length) {
    return null;
  }

  try {
    const srcPath = result.filePaths[0];
    const buffer = fs.readFileSync(srcPath);
    const ext = path.extname(srcPath).replace('.', '').toLowerCase();
    return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${buffer.toString('base64')}`;
  } catch (err) {
    console.error('Error reading artwork image:', err);
    return null;
  }
});

// Read audio file buffer
ipcMain.handle('read-audio-buffer', async (_event, filePath) => {
  try {
    if (fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      const ext = path.extname(filePath).replace('.', '').toLowerCase();
      const mime = ext === 'm4a' ? 'mp4' : ext;
      return `data:audio/${mime};base64,${buffer.toString('base64')}`;
    }
  } catch (err) {
    console.error('Failed to read audio buffer:', err);
  }
  return '';
});

// Hotkey Registration (Managed via Low-Level Keyboard Hook so regular typing is NEVER blocked)
ipcMain.handle('register-hotkey', async (_event, { hotkey, soundId }) => {
  if (!hotkey) return false;
  const norm = normalizeKey(hotkey);
  if (!norm) return false;

  registeredHotkeys.set(norm, soundId);
  console.log(`[GlobalKeyHook] Registered hotkey '${hotkey}' -> norm: '${norm}' -> soundId: '${soundId}'`);
  return true;
});

ipcMain.handle('unregister-hotkey', async (_event, hotkey) => {
  if (!hotkey) return false;
  const norm = normalizeKey(hotkey);
  if (!norm) return false;

  registeredHotkeys.delete(norm);
  console.log(`[GlobalKeyHook] Unregistered hotkey '${hotkey}' -> norm: '${norm}'`);
  return true;
});

ipcMain.handle('unregister-all-hotkeys', async () => {
  try {
    registeredHotkeys.clear();
    console.log('[GlobalKeyHook] Unregistered all hotkeys.');
    return true;
  } catch (err) {
    console.error('Failed to unregister all hotkeys:', err);
    return false;
  }
});

// Rename Virtual Mic to "Prism Virtual Microphone" via elevated PowerShell
ipcMain.handle('rename-virtual-mic', async () => {
  return new Promise((resolve) => {
    try {
      const psCommand = `
        $cap = Get-ChildItem 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Capture' | ForEach-Object {
          $p = Get-ItemProperty "$($_.PSPath)\\Properties" -ErrorAction SilentlyContinue
          if ($p -and ($p.'{a45c254e-df1c-4efd-8020-67d146a850e0},2' -like '*CABLE*')) { $_ }
        }
        if ($cap) {
          New-ItemProperty -Path "$($cap.PSPath)\\Properties" -Name '{b3f8fa53-0004-438e-9002-0d4e698b45ab},6' -Value 'Prism Virtual Microphone' -PropertyType String -Force
        }
      `.replace(/\r?\n\s*/g, ' ');

      const child = spawn('powershell.exe', [
        '-NoProfile',
        '-ExecutionPolicy', 'Bypass',
        '-Command', `Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -Command \\"${psCommand}\\""`
      ], { windowsHide: true });

      child.on('close', () => resolve(true));
      child.on('error', () => resolve(false));
    } catch (e) {
      resolve(false);
    }
  });
});

// GitHub Release Update Checker helper
function fetchLatestGitHubRelease() {
  return new Promise((resolve) => {
    let currentVersion = '1.7.14';
    try {
      const pkgPath = path.join(__dirname, '../package.json');
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        if (pkg.version) currentVersion = pkg.version;
      }
    } catch (e) {}

    const owner = 'fafaidot';
    const repo = 'Prism-Soundboard';

    const options = {
      hostname: 'api.github.com',
      path: `/repos/${owner}/${repo}/releases/latest`,
      headers: {
        'User-Agent': 'PRISM-App',
        'Accept': 'application/vnd.github.v3+json',
      },
    };

    const req = https.get(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        try {
          if (res.statusCode === 404) {
            return resolve({
              hasUpdate: false,
              currentVersion,
              message: `No public releases found yet for ${owner}/${repo}.`,
              owner,
              repo,
            });
          }

          if (res.statusCode !== 200) {
            return resolve({
              hasUpdate: false,
              currentVersion,
              error: `GitHub API returned HTTP ${res.statusCode}`,
              owner,
              repo,
            });
          }

          const release = JSON.parse(data);
          const latestTag = (release.tag_name || release.name || '').replace(/^v/i, '').trim();
          const cleanCurrent = currentVersion.replace(/^v/i, '').trim();

          const isNewer = compareSemver(latestTag, cleanCurrent) > 0;

          // Strictly prefer the NSIS Setup installer asset (.exe with 'setup' in name/URL); never pick standalone portable when Setup exists
          let downloadUrl = release.html_url;
          if (Array.isArray(release.assets)) {
            const setupAsset = release.assets.find((a) => {
              const name = (a.name || '').toLowerCase();
              const url = (a.browser_download_url || '').toLowerCase();
              return (
                (name.includes('setup') && name.endsWith('.exe')) ||
                (url.includes('setup') && url.endsWith('.exe'))
              );
            });
            const msiAsset = release.assets.find((a) => (a.name || '').toLowerCase().endsWith('.msi'));
            const targetAsset = setupAsset || msiAsset;
            if (targetAsset && targetAsset.browser_download_url) {
              downloadUrl = targetAsset.browser_download_url;
            }
          }

          resolve({
            hasUpdate: isNewer,
            currentVersion,
            latestVersion: latestTag || release.tag_name,
            releaseName: release.name || release.tag_name,
            releaseNotes: release.body || '',
            publishedAt: release.published_at,
            releaseUrl: release.html_url,
            downloadUrl,
            owner,
            repo,
          });
        } catch (parseErr) {
          resolve({
            hasUpdate: false,
            currentVersion,
            error: 'Failed to parse release information.',
          });
        }
      });
    });

    req.on('error', (err) => {
      resolve({
        hasUpdate: false,
        currentVersion,
        error: err.message || 'Network error while checking updates.',
      });
    });

    req.setTimeout(6000, () => {
      req.destroy();
      resolve({
        hasUpdate: false,
        currentVersion,
        error: 'Update check timed out.',
      });
    });
  });
}

// GitHub Release Update Checker IPC
ipcMain.handle('check-app-updates', async () => {
  return fetchLatestGitHubRelease();
});

// Direct in-app update downloader and installer (No browser needed)
ipcMain.handle('download-and-install-update', async (event, downloadUrl) => {
  if (!downloadUrl) {
    return { success: false, error: 'No download URL provided.' };
  }

  const senderWindow = BrowserWindow.fromWebContents(event.sender) || mainWindow;

  return new Promise((resolve) => {
    try {
      const tempDir = app.getPath('temp');
      const installerFileName = `PRISM_Setup_Update_${Date.now()}.exe`;
      const installerPath = path.join(tempDir, installerFileName);
      const fileStream = fs.createWriteStream(installerPath);

      function downloadStream(url, redirectCount = 0) {
        if (redirectCount > 10) {
          fileStream.close();
          try { fs.unlinkSync(installerPath); } catch (e) {}
          return resolve({ success: false, error: 'Too many download redirects.' });
        }

        const client = url.startsWith('https') ? https : http;
        const options = {
          headers: {
            'User-Agent': 'Prism-Soundboard-Updater',
            Accept: 'application/octet-stream, */*',
          },
        };

        const req = client.get(url, options, (res) => {
          // Follow HTTP redirects (GitHub asset releases redirect to AWS S3 CDN)
          if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
            res.resume();
            return downloadStream(res.headers.location, redirectCount + 1);
          }

          if (res.statusCode !== 200) {
            fileStream.close();
            try { fs.unlinkSync(installerPath); } catch (e) {}
            return resolve({
              success: false,
              error: `Server responded with HTTP status ${res.statusCode}`,
            });
          }

          const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
          let transferredBytes = 0;
          let lastReportPercent = -1;

          res.on('data', (chunk) => {
            transferredBytes += chunk.length;
            fileStream.write(chunk);

            if (totalBytes > 0 && senderWindow && !senderWindow.isDestroyed()) {
              const percent = Math.min(100, Math.round((transferredBytes / totalBytes) * 100));
              if (percent !== lastReportPercent) {
                lastReportPercent = percent;
                senderWindow.webContents.send('update-download-progress', {
                  percent,
                  transferred: transferredBytes,
                  total: totalBytes,
                });
              }
            }
          });

          res.on('end', () => {
            fileStream.end(() => {
              if (senderWindow && !senderWindow.isDestroyed()) {
                senderWindow.webContents.send('update-download-progress', {
                  percent: 100,
                  transferred: transferredBytes,
                  total: totalBytes || transferredBytes,
                });
              }

              // Give Windows filesystem a brief moment to release handles, then launch installer
              setTimeout(() => {
                try {
                  console.log('[Updater] Launching downloaded installer:', installerPath);
                  const child = spawn(installerPath, [], {
                    detached: true,
                    stdio: 'ignore',
                  });
                  child.unref();

                  // Safely quit running instance (bypassing minimize-to-tray) so NSIS Setup can overwrite files cleanly
                  setTimeout(() => {
                    app.isQuitting = true;
                    app.quit();
                  }, 600);

                  resolve({ success: true });
                } catch (spawnErr) {
                  console.error('[Updater] Failed to execute installer:', spawnErr);
                  resolve({
                    success: false,
                    error: `Failed to launch installer: ${spawnErr.message}`,
                  });
                }
              }, 400);
            });
          });

          res.on('error', (err) => {
            fileStream.close();
            try { fs.unlinkSync(installerPath); } catch (e) {}
            resolve({ success: false, error: err.message || 'Stream error during download.' });
          });
        });

        req.on('error', (err) => {
          fileStream.close();
          try { fs.unlinkSync(installerPath); } catch (e) {}
          resolve({ success: false, error: err.message || 'Network error while connecting.' });
        });
      }

      downloadStream(downloadUrl);
    } catch (err) {
      resolve({ success: false, error: err.message || 'Unknown updater error.' });
    }
  });
});

// Video Clips & Merged Storage IPC Handlers
const videoThumbInFlight = new Map();
const videoThumbQueue = [];
let videoThumbActiveWorkers = 0;
const VIDEO_THUMB_CONCURRENCY = 3;

function drainVideoThumbQueue() {
  while (videoThumbActiveWorkers < VIDEO_THUMB_CONCURRENCY && videoThumbQueue.length > 0) {
    const job = videoThumbQueue.shift();
    if (!job) break;
    videoThumbActiveWorkers += 1;
    const ffmpeg = getFfmpegPath();
    const args = [
      '-ss', '0.5',
      '-i', job.filePath,
      '-frames:v', '1',
      '-vf', 'scale=480:-2',
      '-q:v', '5',
      '-y',
      job.thumbPath,
    ];
    const child = spawn(ffmpeg, args, { windowsHide: true });
    child.on('close', (code) => {
      videoThumbActiveWorkers -= 1;
      if (code === 0 && fs.existsSync(job.thumbPath)) {
        job.resolve(job.thumbPath);
      } else {
        // Retry at 0s in case video is shorter than 0.5s
        const retry = spawn(
          ffmpeg,
          ['-i', job.filePath, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', '-y', job.thumbPath],
          { windowsHide: true }
        );
        retry.on('close', () => {
          job.resolve(fs.existsSync(job.thumbPath) ? job.thumbPath : '');
        });
        retry.on('error', () => job.resolve(''));
      }
      drainVideoThumbQueue();
    });
    child.on('error', () => {
      videoThumbActiveWorkers -= 1;
      job.resolve('');
      drainVideoThumbQueue();
    });
  }
}

ipcMain.handle('get-video-thumbnail', async (_event, filePath) => {
  try {
    if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) return '';
    const stat = fs.statSync(filePath);
    const cacheDir = path.join(app.getPath('userData'), 'video_thumbs');
    if (!fs.existsSync(cacheDir)) {
      fs.mkdirSync(cacheDir, { recursive: true });
    }
    const hash = crypto
      .createHash('md5')
      .update(`${filePath}|${stat.size}|${Math.floor(stat.mtimeMs)}`)
      .digest('hex');
    const thumbPath = path.join(cacheDir, `${hash}.jpg`);
    if (fs.existsSync(thumbPath)) {
      return thumbPath;
    }
    if (videoThumbInFlight.has(thumbPath)) {
      return videoThumbInFlight.get(thumbPath);
    }
    const promise = new Promise((resolve) => {
      videoThumbQueue.push({ filePath, thumbPath, resolve });
      drainVideoThumbQueue();
    }).finally(() => {
      videoThumbInFlight.delete(thumbPath);
    });
    videoThumbInFlight.set(thumbPath, promise);
    return promise;
  } catch (err) {
    return '';
  }
});

ipcMain.handle('load-video-clips', async () => {
  return storageManager.loadVideoClips();
});

ipcMain.handle('save-video-clips', async (_event, clips) => {
  try {
    storageManager.saveVideoClips(clips);
    broadcastVideoClipsUpdate(clips);
    return true;
  } catch (err) {
    console.error('Failed to save video clips:', err);
    return false;
  }
});

// Native GPU Instant Replay IPC Handlers
ipcMain.handle('replay-start', async (_event, durationSeconds) => {
  try {
    return await replayEngine.start(durationSeconds);
  } catch (err) {
    console.error('[ReplayEngine] replay-start error:', err);
    return false;
  }
});

ipcMain.handle('replay-stop', async () => {
  replayEngine.stop();
  return true;
});

ipcMain.handle('replay-set-duration', async (_event, durationSeconds) => {
  replayEngine.setDuration(durationSeconds);
  return true;
});

ipcMain.handle('replay-get-status', async () => {
  return replayEngine.getStatus();
});

function cleanAppOrGameName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let name = raw
    .replace(/\u2122|\u00AE|\u00A9/g, '')
    .replace(/-Win64-Shipping|-Win32-Shipping|\.exe$/gi, '')
    .trim();
  if (!name || name.length < 2) return '';
  const lower = name.toLowerCase();
  if (
    lower === 'electron' ||
    lower === 'prism soundboard' ||
    lower === 'prism' ||
    lower === 'applicationframehost' ||
    lower === 'shellexperiencehost' ||
    lower === 'searchhost' ||
    lower === 'explorer' ||
    lower === 'windows explorer' ||
    lower === 'microsoft® windows® operating system' ||
    lower === 'microsoft windows operating system'
  ) {
    return '';
  }
  return name;
}

function resolveGameAlias(rawName) {
  if (!rawName || rawName === 'Desktop') return rawName || 'Desktop';
  try {
    const s = storageManager.loadSettings() || {};
    const aliases = s.gameAliases || {};
    const lowerRaw = rawName.toLowerCase();
    for (const [k, v] of Object.entries(aliases)) {
      if (k && k.toLowerCase() === lowerRaw && typeof v === 'string' && v.trim()) {
        return v.trim();
      }
    }
  } catch (_) {}
  return rawName;
}

function recordDetectedGame(rawName) {
  if (!rawName || rawName === 'Desktop') return;
  try {
    const s = storageManager.loadSettings() || {};
    const list = Array.isArray(s.detectedGames) ? [...s.detectedGames] : [];
    const exists = list.some((g) => g.toLowerCase() === rawName.toLowerCase());
    if (!exists) {
      const updatedList = [rawName, ...list].slice(0, 50);
      const nextSettings = { ...s, detectedGames: updatedList };
      storageManager.saveSettings(nextSettings, true);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('settings-sync', nextSettings);
      }
    }
  } catch (_) {}
}

function detectForegroundGameName() {
  return new Promise((resolve) => {
    const ps = [
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public class FgWin {',
      '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
      '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
      '}',
      '"@',
      '$h = [FgWin]::GetForegroundWindow()',
      '$p = [uint32]0',
      '[void][FgWin]::GetWindowThreadProcessId($h, [ref]$p)',
      '$proc = Get-Process -Id $p -ErrorAction SilentlyContinue',
      'if ($proc) {',
      '  $pn = $proc.ProcessName',
      '  $prod = ""; try { $prod = $proc.MainModule.FileVersionInfo.ProductName } catch {}',
      '  $desc = ""; try { $desc = $proc.MainModule.FileVersionInfo.FileDescription } catch {}',
      '  $wt = $proc.MainWindowTitle',
      '  Write-Output "$pn`t$prod`t$desc`t$wt"',
      '}',
    ].join('\n');
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 1800 },
      (err, stdout) => {
        if (err || !stdout) return resolve('Desktop');
        const parts = stdout.trim().split('\t');
        const candidates = [parts[1], parts[2], parts[0], parts[3]];
        for (const c of candidates) {
          const cleaned = cleanAppOrGameName(c);
          if (cleaned) {
            recordDetectedGame(cleaned);
            return resolve(resolveGameAlias(cleaned));
          }
        }
        resolve('Desktop');
      }
    );
  });
}

function formatClipMetadataTitle(gameName) {
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${gameName || 'Desktop'} · ${dateStr} · ${timeStr}`;
}

function formatAudioClipTitle() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `Clip · ${timeStr} · ${dateStr}`;
}

let clipToastWindow = null;
let clipToastHideTimer = null;

function formatToastDuration(sec) {
  const s = Math.max(1, Math.round(Number(sec) || 5));
  if (s >= 60 && s % 60 === 0) {
    return `Last ${s / 60} min`;
  }
  if (s > 60) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `Last ${m}m ${rem}s`;
  }
  return `Last ${s}s`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showClipToast({ kind = 'video', durationSeconds = 30, subtitle = '' }) {
  try {
    const { screen } = require('electron');
    const cursorPoint = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursorPoint) || screen.getPrimaryDisplay();
    const wa = display.workArea || display.bounds;

    const toastW = 330;
    const toastH = 84;
    const margin = 20;
    const x = Math.round(wa.x + wa.width - toastW - margin);
    const y = Math.round(wa.y + margin);

    const heading = kind === 'audio' ? 'Audio clip saved' : 'Clip saved';
    const durLabel = formatToastDuration(durationSeconds);
    const subText = subtitle ? `${durLabel} · ${subtitle}` : durLabel;
    const displayMs = 3600;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('clip-saved-sfx', kind);
    }

    if (!clipToastWindow || clipToastWindow.isDestroyed()) {
      clipToastWindow = new BrowserWindow({
        width: toastW,
        height: toastH,
        x,
        y,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        alwaysOnTop: true,
        focusable: false,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        hasShadow: false,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      clipToastWindow.setAlwaysOnTop(true, 'screen-saver');
      clipToastWindow.setVisibleOnAllWorkspaces(true);
      clipToastWindow.setIgnoreMouseEvents(true);
    } else {
      clipToastWindow.setBounds({ x, y, width: toastW, height: toastH });
    }

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
    font-family: "Segoe UI", "Segoe UI Variable", sans-serif;
    user-select: none;
  }
  .toast {
    position: relative;
    width: ${toastW - 8}px;
    height: ${toastH - 8}px;
    margin: 4px;
    border-radius: 14px;
    background: #141417;
    border: 1px solid #26262c;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
    display: flex;
    align-items: center;
    gap: 13px;
    padding: 0 16px 4px 14px;
    overflow: hidden;
    animation: slideIn 220ms cubic-bezier(0.22, 1, 0.36, 1) both,
               fadeOut 260ms ease-in ${displayMs - 260}ms forwards;
  }
  .badge {
    width: 42px;
    height: 42px;
    border-radius: 999px;
    background: #0b0b0d;
    border: 1px solid #232329;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .badge svg {
    width: 24px;
    height: 24px;
  }
  .meta {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .title {
    font-size: 15px;
    font-weight: 700;
    color: #f4f4f5;
    letter-spacing: -0.01em;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sub {
    font-size: 12px;
    font-weight: 500;
    color: #a1a1aa;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar-track {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 6px;
    height: 3px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    overflow: hidden;
  }
  .bar-fill {
    height: 100%;
    width: 100%;
    border-radius: 999px;
    background: #f4f4f5;
    transform-origin: left center;
    animation: drain ${displayMs - 220}ms linear 120ms forwards;
  }
  @keyframes slideIn {
    from { opacity: 0; transform: translateX(18px) scale(0.97); }
    to   { opacity: 1; transform: translateX(0) scale(1); }
  }
  @keyframes fadeOut {
    from { opacity: 1; transform: translateY(0); }
    to   { opacity: 0; transform: translateY(-6px); }
  }
  @keyframes drain {
    from { transform: scaleX(1); }
    to   { transform: scaleX(0); }
  }
</style>
</head>
<body>
  <div class="toast">
    <div class="badge">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <g fill="#ffffff">
          <polygon points="122,27.5 38,76 38,167 122,118.5" />
          <polygon points="45,180 122,224.5 122,135.5" />
          <polygon points="136,28.5 218,76 218,180 136,227.5" />
        </g>
      </svg>
    </div>
    <div class="meta">
      <div class="title">${escapeHtml(heading)}</div>
      <div class="sub">${escapeHtml(subText)}</div>
    </div>
    <div class="bar-track"><div class="bar-fill"></div></div>
  </div>
</body>
</html>`;

    clipToastWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).then(() => {
      if (clipToastWindow && !clipToastWindow.isDestroyed()) {
        clipToastWindow.setAlwaysOnTop(true, 'screen-saver');
        clipToastWindow.showInactive();
      }
    }).catch(() => {});

    if (clipToastHideTimer) clearTimeout(clipToastHideTimer);
    clipToastHideTimer = setTimeout(() => {
      if (clipToastWindow && !clipToastWindow.isDestroyed()) {
        clipToastWindow.hide();
      }
    }, displayMs + 120);
  } catch (err) {
    console.warn('[ClipToast] Failed to show overlay:', err);
  }
}

ipcMain.handle('replay-save-audio-clip', async (_event, { durationSeconds, title } = {}) => {
  try {
    ensureStorageDirectories();
    const effectiveTitle = title || formatAudioClipTitle();
    const res = replayEngine.saveAudioClip({
      audioDir: AUDIO_DIR,
      durationSeconds: durationSeconds || 5,
      title: effectiveTitle,
    });
    if (res.success) {
      showClipToast({
        kind: 'audio',
        durationSeconds: res.duration || durationSeconds || 5,
        subtitle: 'Soundboard',
      });
      remoteServer.broadcastToast(`Saved audio clip: ${res.title}`, 'success');
    }
    return res;
  } catch (err) {
    console.error('[ReplayEngine] replay-save-audio-clip error:', err);
    return { success: false, error: err.message || 'Failed to save audio clip.' };
  }
});

ipcMain.handle('replay-save-clip', async (_event, { title, durationSeconds, game } = {}) => {
  try {
    ensureStorageDirectories();
    const gameName = game || (await detectForegroundGameName());
    const effectiveTitle = title || formatClipMetadataTitle(gameName);
    const res = await replayEngine.saveClip({
      videosDir: VIDEOS_DIR,
      title: effectiveTitle,
      durationSeconds,
      game: gameName,
    });
    if (res.success && res.clip) {
      const existingClips = storageManager.loadVideoClips();
      const updated = [res.clip, ...existingClips];
      storageManager.saveVideoClips(updated, true);
      broadcastVideoClipsUpdate(updated);
      showClipToast({
        kind: 'video',
        durationSeconds: res.clip.duration || durationSeconds || 30,
        subtitle: res.clip.game || gameName,
      });
      remoteServer.broadcastToast(`Saved video clip: ${res.clip.title}`, 'success');
    }
    return res;
  } catch (err) {
    console.error('[ReplayEngine] replay-save-clip error:', err);
    return { success: false, error: err.message || 'Failed to save clip.' };
  }
});

ipcMain.handle('trim-video-clip', async (_event, { clipId, startSec, endSec, saveAsNew }) => {
  try {
    ensureStorageDirectories();
    const clips = storageManager.loadVideoClips();
    const target = clips.find((c) => c.id === clipId);
    if (!target || !target.filePath || !fs.existsSync(target.filePath)) {
      return null;
    }

    const newId = saveAsNew ? `clip_${Date.now()}` : target.id;
    const tempOut = path.join(VIDEOS_DIR, `${newId}_trim_${Date.now()}.mp4`);
    await replayEngine.trimClip({
      inputPath: target.filePath,
      outputPath: tempOut,
      startSec: Math.max(0, Number(startSec) || 0),
      endSec: Math.max(0.2, Number(endSec) || target.duration),
    });

    const trimmedDuration = Math.round(Math.max(0.2, endSec - startSec) * 10) / 10;

    if (saveAsNew) {
      const finalPath = path.join(VIDEOS_DIR, `${newId}.mp4`);
      fs.renameSync(tempOut, finalPath);
      const stats = fs.statSync(finalPath);
      const newClip = {
        ...target,
        id: newId,
        title: `${target.title} (Trimmed)`,
        filePath: finalPath,
        duration: trimmedDuration,
        fileSize: stats.size,
        dateAdded: Date.now(),
      };
      const updated = [newClip, ...clips];
      storageManager.saveVideoClips(updated, true);
      broadcastVideoClipsUpdate(updated);
      return newClip;
    } else {
      const finalPath = target.filePath.replace(/\.[^.]+$/, '.mp4');
      if (target.filePath !== finalPath && fs.existsSync(target.filePath)) {
        try { fs.unlinkSync(target.filePath); } catch (_) {}
      }
      if (fs.existsSync(finalPath)) {
        try { fs.unlinkSync(finalPath); } catch (_) {}
      }
      fs.renameSync(tempOut, finalPath);
      const stats = fs.statSync(finalPath);
      const updatedClip = {
        ...target,
        filePath: finalPath,
        duration: trimmedDuration,
        fileSize: stats.size,
      };
      const updated = clips.map((c) => (c.id === clipId ? updatedClip : c));
      storageManager.saveVideoClips(updated, true);
      broadcastVideoClipsUpdate(updated);
      return updatedClip;
    }
  } catch (err) {
    console.error('[ReplayEngine] trim-video-clip error:', err);
    return null;
  }
});

ipcMain.handle('save-recorded-video-clip', async (_event, { base64, duration, title, game, width, height }) => {
  try {
    ensureStorageDirectories();
    const clipId = `clip_${Date.now()}`;
    // Find the exact base64 payload after ';base64,' (supporting any codec parameters like ;codecs=vp9,opus;base64,)
    const base64Marker = ';base64,';
    const markerIndex = base64.indexOf(base64Marker);
    const cleanBase64 = markerIndex !== -1 
      ? base64.substring(markerIndex + base64Marker.length) 
      : (base64.includes(',') ? base64.substring(base64.lastIndexOf(',') + 1) : base64);
    const buffer = Buffer.from(cleanBase64, 'base64');

    const finalFilePath = path.join(VIDEOS_DIR, `${clipId}.webm`);
    fs.writeFileSync(finalFilePath, buffer);

    const stats = fs.statSync(finalFilePath);
    const newClip = {
      id: clipId,
      title: title || 'Untitled',
      filePath: finalFilePath,
      duration: duration || 15,
      fileSize: stats.size,
      dateAdded: Date.now(),
      isFavorite: false,
      game: game || 'Game',
      width: width || 1920,
      height: height || 1080,
    };

    const existingClips = storageManager.loadVideoClips();
    const updated = [newClip, ...existingClips];
    storageManager.saveVideoClips(updated, true);

    broadcastVideoClipsUpdate(updated);
    remoteServer.broadcastToast(`Saved video clip: ${newClip.title}`, 'success');

    return newClip;
  } catch (err) {
    console.error('Error saving recorded video clip:', err);
    throw err;
  }
});

ipcMain.handle('delete-video-clip', async (_event, clipId) => {
  try {
    const clips = storageManager.loadVideoClips();
    const target = clips.find((c) => c.id === clipId);
    if (target && target.filePath && fs.existsSync(target.filePath)) {
      try {
        fs.unlinkSync(target.filePath);
      } catch (e) {}
    }
    const updated = clips.filter((c) => c.id !== clipId);
    storageManager.saveVideoClips(updated, true);

    broadcastVideoClipsUpdate(updated);
    return true;
  } catch (err) {
    console.error('Error deleting video clip:', err);
    return false;
  }
});

ipcMain.handle('rename-video-clip', async (_event, { clipId, newTitle }) => {
  try {
    const clips = storageManager.loadVideoClips();
    const updated = clips.map((c) => (c.id === clipId ? { ...c, title: newTitle } : c));
    storageManager.saveVideoClips(updated, true);

    broadcastVideoClipsUpdate(updated);
    return true;
  } catch (err) {
    console.error('Error renaming video clip:', err);
    return false;
  }
});

ipcMain.handle('update-video-clip-game', async (_event, { clipId, newGame }) => {
  try {
    const cleanGame = typeof newGame === 'string' ? newGame.trim() : '';
    const clips = storageManager.loadVideoClips();
    const updated = clips.map((c) => (c.id === clipId ? { ...c, game: cleanGame || undefined } : c));
    storageManager.saveVideoClips(updated, true);

    broadcastVideoClipsUpdate(updated);
    return true;
  } catch (err) {
    console.error('Error updating video clip game:', err);
    return false;
  }
});

ipcMain.handle('toggle-favorite-video-clip', async (_event, clipId) => {
  try {
    const clips = storageManager.loadVideoClips();
    const updated = clips.map((c) => (c.id === clipId ? { ...c, isFavorite: !c.isFavorite } : c));
    storageManager.saveVideoClips(updated, true);

    broadcastVideoClipsUpdate(updated);
    return true;
  } catch (err) {
    console.error('Error toggling favorite video clip:', err);
    return false;
  }
});

ipcMain.handle('show-item-in-folder', async (_event, filePath) => {
  try {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return true;
    }
  } catch (e) {}
  return false;
});

// Copy video/audio file to Windows clipboard as CF_HDROP (paste directly into Discord / Explorer with Ctrl+V)
ipcMain.handle('copy-file-to-clipboard', async (_event, filePath) => {
  try {
    if (!filePath || !fs.existsSync(filePath)) return false;
    const escaped = filePath.replace(/'/g, "''");
    await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `Set-Clipboard -LiteralPath '${escaped}'`],
        { windowsHide: true, timeout: 4000 },
        (err) => (err ? reject(err) : resolve())
      );
    });
    return true;
  } catch (err) {
    console.warn('[Clipboard] Failed to copy file to clipboard:', err);
    return false;
  }
});

// Extract audio from video clip into a Soundboard button item
ipcMain.handle('extract-audio-from-video-clip', async (_event, clip) => {
  try {
    if (!clip || !clip.filePath || !fs.existsSync(clip.filePath)) return null;

    ensureStorageDirectories();
    const soundId = `snd_${Date.now()}`;
    const ext = path.extname(clip.filePath) || '.webm';
    const audioFileName = `${soundId}${ext}`;
    const destAudioPath = path.join(AUDIO_DIR, audioFileName);

    // Copy clip into sounds directory as accessible media file
    fs.copyFileSync(clip.filePath, destAudioPath);

    const soundItem = {
      id: soundId,
      title: clip.title || 'Extracted Audio Clip',
      author: clip.game || 'Gameplay Clip',
      audioPath: destAudioPath,
      thumbnail: '',
      duration: clip.duration || 5,
      hotkey: '',
      volume: 100,
      reproductionMode: 'overlap',
      reproductionOptions: {
        stopOtherSounds: false,
        muteOtherSounds: false,
        muteVoice: false,
        loop: false,
      },
      playCount: 0,
      isFavorite: false,
      category: 'Clips',
      source: 'clip',
      dateAdded: Date.now(),
    };

    // Append to sounds library using storageManager
    const currentSounds = getEffectiveSounds();
    const updatedSounds = [soundItem, ...currentSounds];
    commitRemoteSoundsChange(updatedSounds);

    return soundItem;
  } catch (err) {
    console.error('Failed to extract audio from video clip:', err);
    return null;
  }
});

// Storage folder management & Automatic Migration
ipcMain.handle('get-storage-directories', async () => {
  return {
    root: storageManager.activeStorageRoot,
    sounds: storageManager.audioDir,
    videos: storageManager.videosDir,
  };
});

ipcMain.handle('select-storage-folder-dialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Unified Storage Folder (Contains /Sounds and /Videos)',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('change-storage-location', async (event, newRootPath) => {
  try {
    const result = await storageManager.changeStorageLocation(newRootPath, (progress) => {
      if (event.sender && !event.sender.isDestroyed()) {
        event.sender.send('storage-relocation-progress', progress);
      }
    });

    if (result.success) {
      activeStorageRoot = storageManager.activeStorageRoot;
      AUDIO_DIR = storageManager.audioDir;
      VIDEOS_DIR = storageManager.videosDir;
      DELETED_DIR = storageManager.recycleDir;
      startVideosDirectoryWatcher();

      const sounds = storageManager.loadSounds();
      const clips = storageManager.loadVideoClips();
      latestSoundsCache = sounds;
      remoteServer.updateSounds(sounds);
      remoteServer.updateVideoClips(clips);

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sounds-updated', sounds);
        mainWindow.webContents.send('video-clips-updated', clips);
      }
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('sounds-updated', sounds);
        overlayWindow.webContents.send('video-clips-updated', clips);
      }
    }

    return result;
  } catch (err) {
    console.error('Error changing storage location:', err);
    return { success: false, error: err.message || 'Failed to move storage files.' };
  }
});

async function getCombinedRemoteStatus() {
  const status = await remoteServer.getStatus();
  return {
    ...status,
    tunnel: tunnelManager.getStatus(),
  };
}

function pushRemoteServerStatus(status) {
  const combined = {
    ...status,
    tunnel: tunnelManager.getStatus(),
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('remote-server-status-updated', combined);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('remote-server-status-updated', combined);
  }
}

async function initRemoteServer() {
  const initialSettings = storageManager.loadSettings();
  const initialSounds = storageManager.loadSounds();
  const initialClips = storageManager.loadVideoClips();
  const initialPlaylists = storageManager.loadPlaylists();

  latestSoundsCache = initialSounds;
  remoteServer.updateSounds(initialSounds);
  remoteServer.updateVideoClips(initialClips);
  remoteServer.updatePlaylists(initialPlaylists);

  tunnelManager.configure({
    userDataBinDir: path.join(app.getPath('appData'), 'Prism Soundboard', 'bin'),
    resourcesPath: process.resourcesPath || '',
    onStatusChange: () => {
      remoteServer.getStatus().then(pushRemoteServerStatus).catch(() => {});
    },
  });

  remoteServer.configure({
    distDir: path.join(__dirname, '../dist'),
    devServerUrl: process.env.VITE_DEV_SERVER_URL || '',
    appVersion: app.getVersion(),
    handlers: {
      onStatusChanged: (status) => {
        pushRemoteServerStatus(status);
      },
      playPlaylist: async (playlistId, opts = {}) => {
        const lists = storageManager.loadPlaylists();
        const pl = lists.find((p) => p.id === playlistId);
        if (!pl) return false;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('remote-play-playlist', {
            playlistId,
            shuffle: !!opts.shuffle,
            startIndex: typeof opts.startIndex === 'number' ? opts.startIndex : 0,
          });
        }
        return true;
      },
      queueAction: async (payload) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('live-queue-action', payload);
        }
        return true;
      },
      savePlaylistsFromRemote: async (nextPlaylists) => {
        storageManager.savePlaylists(nextPlaylists);
        remoteServer.updatePlaylists(nextPlaylists);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('playlists-updated', nextPlaylists);
        }
        if (overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.webContents.send('playlists-updated', nextPlaylists);
        }
        return nextPlaylists;
      },
      downloadYouTubeToPlaylist: async (playlistId, { url, title, thumbnail, durationSec }) => {
        const lists = Array.isArray(remoteServer.state?.playlists)
          ? remoteServer.state.playlists
          : storageManager.loadPlaylists();
        const target = lists.find((p) => p.id === playlistId);
        if (!target) return null;
        const downloaded = await performDownloadYouTubeAudio(url, title, {
          targetDir: storageManager.getPlaylistSubdir(target.name),
        });
        const newTrack = {
          id: `plt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: downloaded.title,
          author: downloaded.author,
          audioPath: downloaded.filePath,
          thumbnail: downloaded.thumbnail || thumbnail || '',
          duration: downloaded.duration || durationSec || 0,
          volume: 100,
          dateAdded: Date.now(),
        };
        const latestLists = Array.isArray(remoteServer.state?.playlists)
          ? remoteServer.state.playlists
          : storageManager.loadPlaylists();
        const updatedLists = latestLists.map((p) =>
          p.id === playlistId
            ? { ...p, tracks: [...(Array.isArray(p.tracks) ? p.tracks : []), newTrack], updatedAt: Date.now() }
            : p
        );
        storageManager.savePlaylists(updatedLists);
        remoteServer.updatePlaylists(updatedLists);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('playlists-updated', updatedLists);
        }
        if (overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.webContents.send('playlists-updated', updatedLists);
        }
        remoteServer.broadcastToast(`Added "${newTrack.title}" to ${target.name}`, 'success');
        return updatedLists.find((p) => p.id === playlistId) || null;
      },
      triggerSound: async (soundId, actor) => {
        const sounds = getEffectiveSounds();
        const exists = sounds.some((s) => s.id === soundId);
        if (!exists) return false;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('remote-trigger-sound', { soundId, actor });
          return true;
        }
        return false;
      },
      stopAll: async () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('panic-hotkey-triggered', { skipRemoteLog: true });
        }
      },
      togglePauseSound: async (soundId) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('live-toggle-pause-sound', soundId);
        }
      },
      seekSound: async (soundId, progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('live-seek-sound', { soundId, progress });
        }
      },
      skipSound: async (soundId, deltaSeconds) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('live-skip-sound', { soundId, deltaSeconds });
        }
      },
      triggerAudioClip: async (duration) => {
        const currentSettings = storageManager.loadSettings();
        if (typeof duration === 'number' && duration >= 3 && duration <= 60 && duration !== currentSettings.recordDuration) {
          const nextSettings = { ...currentSettings, recordDuration: duration };
          storageManager.saveSettings(nextSettings, true);
          remoteServer.updateSettings(nextSettings);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('settings-sync', nextSettings);
          }
          if (overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('settings-sync', nextSettings);
          }
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('trigger-record-clip');
        }
      },
      triggerVideoClip: async (duration) => {
        const currentSettings = storageManager.loadSettings();
        if (typeof duration === 'number' && duration >= 5 && duration <= 120 && duration !== currentSettings.videoClipDuration) {
          const nextSettings = { ...currentSettings, videoClipDuration: duration };
          storageManager.saveSettings(nextSettings, true);
          remoteServer.updateSettings(nextSettings);
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('settings-sync', nextSettings);
          }
          if (overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('settings-sync', nextSettings);
          }
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('trigger-video-clip');
        }
      },
      updateSound: async (soundId, patch) => {
        const current = getEffectiveSounds();
        const idx = current.findIndex((s) => s.id === soundId);
        if (idx === -1) return null;

        const target = current[idx];
        const allowedPatch = {};
        if (typeof patch.title === 'string' && patch.title.trim()) allowedPatch.title = patch.title.trim().slice(0, 140);
        if (typeof patch.volume === 'number') allowedPatch.volume = Math.max(0, Math.min(200, Math.round(patch.volume)));
        if (typeof patch.speed === 'number') allowedPatch.speed = Math.max(0.5, Math.min(2.0, Math.round(patch.speed * 100) / 100));
        if (typeof patch.pitch === 'number') allowedPatch.pitch = Math.max(-12, Math.min(12, patch.pitch));
        if (typeof patch.isFavorite === 'boolean') allowedPatch.isFavorite = patch.isFavorite;
        if (['overlap', 'pause', 'stop', 'restart', 'push_loop'].includes(patch.reproductionMode)) {
          allowedPatch.reproductionMode = patch.reproductionMode;
        }
        if (patch.reproductionOptions && typeof patch.reproductionOptions === 'object') {
          allowedPatch.reproductionOptions = {
            stopOtherSounds: !!patch.reproductionOptions.stopOtherSounds,
            muteOtherSounds: !!patch.reproductionOptions.muteOtherSounds,
            muteVoice: !!patch.reproductionOptions.muteVoice,
            loop: !!patch.reproductionOptions.loop,
            ...(target.reproductionOptions || {}),
            ...patch.reproductionOptions,
          };
        }
        if (typeof patch.trimStart === 'number') allowedPatch.trimStart = Math.max(0, patch.trimStart);
        if (typeof patch.trimEnd === 'number') allowedPatch.trimEnd = Math.max(0, patch.trimEnd);

        const updatedSound = { ...target, ...allowedPatch };
        const updatedList = current.map((s) => (s.id === soundId ? updatedSound : s));
        commitRemoteSoundsChange(updatedList);

        if (typeof allowedPatch.volume === 'number') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('live-sound-volume-updated', { soundId, volume: allowedPatch.volume });
          }
          if (overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('live-sound-volume-updated', { soundId, volume: allowedPatch.volume });
          }
        }
        if (typeof allowedPatch.speed === 'number') {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('live-sound-speed-updated', { soundId, speed: allowedPatch.speed });
          }
          if (overlayWindow && !overlayWindow.isDestroyed()) {
            overlayWindow.webContents.send('live-sound-speed-updated', { soundId, speed: allowedPatch.speed });
          }
        }

        return updatedSound;
      },
      deleteSound: async (soundId) => {
        const current = getEffectiveSounds();
        const target = current.find((s) => s.id === soundId);
        if (!target) return false;

        if (target.hotkey) {
          const norm = normalizeKey(target.hotkey);
          if (norm) registeredHotkeys.delete(norm);
        }

        storageManager.moveToDeleted(target);
        const filtered = current.filter((s) => s.id !== soundId);
        commitRemoteSoundsChange(filtered);

        const deletedList = storageManager.loadDeletedSounds();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('deleted-sounds-updated', deletedList);
        }
        if (overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.webContents.send('deleted-sounds-updated', deletedList);
        }
        return true;
      },
      uploadSound: async ({ fileName, mimeType, base64, title, duration }) => {
        ensureStorageDirectories();
        const allowedExts = ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac', '.webm'];
        const rawExt = path.extname(String(fileName || 'sound.mp3')).toLowerCase();
        const safeExt = allowedExts.includes(rawExt) ? rawExt : '.mp3';
        const cleanBase = path.basename(String(fileName || 'sound'), rawExt).replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'Phone Upload';
        const destFileName = `mobile_${Date.now()}_${cleanBase}${safeExt}`;
        const destPath = path.join(AUDIO_DIR, destFileName);

        const stripped = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
        const buffer = Buffer.from(stripped, 'base64');
        fs.writeFileSync(destPath, buffer);

        const extKey = safeExt.replace('.', '');
        let mime = mimeType || `audio/${extKey}`;
        if (extKey === 'm4a') mime = 'audio/mp4';
        else if (extKey === 'mp3') mime = 'audio/mpeg';

        const newSound = {
          id: `sound_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          title: (title && String(title).trim()) || cleanBase,
          author: 'Phone Upload',
          source: 'local',
          audioPath: destPath,
          audioData: '',
          thumbnail: '',
          duration: Number(duration) || 0,
          hotkey: '',
          volume: 100,
          reproductionMode: 'stop',
          reproductionOptions: {
            stopOtherSounds: true,
            muteOtherSounds: false,
            muteVoice: false,
            loop: false,
          },
          playCount: 0,
          isFavorite: false,
          dateAdded: Date.now(),
        };

        const current = getEffectiveSounds();
        const updatedList = [newSound, ...current];
        commitRemoteSoundsChange(updatedList);
        remoteServer.broadcastToast(`Added ${newSound.title}`, 'success');
        return newSound;
      },
      searchYouTube: async (query) => performYouTubeSearch(query),
      getTrendingYouTube: async () => performTrendingYouTube(),
      downloadYouTubeSound: async ({ url, title, thumbnail, durationSec }) => {
        const downloaded = await performDownloadYouTubeAudio(url, title);
        const newSound = {
          id: `sound_${Date.now()}_${Math.random().toString(36).substring(7)}`,
          title: downloaded.title,
          author: downloaded.author,
          source: 'youtube',
          audioPath: downloaded.filePath,
          audioData: downloaded.audioData,
          thumbnail: downloaded.thumbnail || thumbnail || '',
          duration: downloaded.duration || durationSec || 0,
          hotkey: '',
          volume: 100,
          reproductionMode: 'stop',
          reproductionOptions: {
            stopOtherSounds: true,
            muteOtherSounds: false,
            muteVoice: false,
            loop: false,
          },
          playCount: 0,
          isFavorite: false,
          dateAdded: Date.now(),
        };

        const current = getEffectiveSounds();
        const updatedList = [newSound, ...current];
        commitRemoteSoundsChange(updatedList);
        remoteServer.broadcastToast(`Added ${newSound.title}`, 'success');
        return newSound;
      },
      updateSettings: async (patch) => {
        const current = storageManager.loadSettings();
        const next = { ...current };
        if (typeof patch.masterMicVolume === 'number') {
          next.masterMicVolume = Math.max(0, Math.min(200, Math.round(patch.masterMicVolume)));
        }
        if (typeof patch.masterSpeakerVolume === 'number') {
          next.masterSpeakerVolume = Math.max(0, Math.min(200, Math.round(patch.masterSpeakerVolume)));
        }
        // Microphone / voice volume controls (micInputVolume, hearMyself, isMicPassThroughEnabled)
        // are intentionally disabled for remote clients to prevent tampering with host voice.
        if (typeof patch.recordDuration === 'number') next.recordDuration = Math.max(3, Math.min(60, patch.recordDuration));
        if (typeof patch.videoClipDuration === 'number') next.videoClipDuration = Math.max(5, Math.min(120, patch.videoClipDuration));

        storageManager.saveSettings(next, true);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('settings-sync', next);
        }
        if (overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.webContents.send('settings-sync', next);
        }
        remoteServer.updateSettings(next);
        return next;
      },
      updateVideoClip: async (clipId, patch) => {
        const clips = storageManager.loadVideoClips();
        const idx = clips.findIndex((c) => c.id === clipId);
        if (idx === -1) return null;
        const target = clips[idx];
        const nextClip = {
          ...target,
          ...(typeof patch.title === 'string' && patch.title.trim() ? { title: patch.title.trim().slice(0, 140) } : {}),
          ...(typeof patch.isFavorite === 'boolean' ? { isFavorite: patch.isFavorite } : {}),
        };
        const updated = clips.map((c) => (c.id === clipId ? nextClip : c));
        storageManager.saveVideoClips(updated, true);
        broadcastVideoClipsUpdate(updated);
        return nextClip;
      },
      deleteVideoClip: async (clipId) => {
        const clips = storageManager.loadVideoClips();
        const target = clips.find((c) => c.id === clipId);
        if (!target) return false;
        if (target.filePath && fs.existsSync(target.filePath)) {
          try {
            fs.unlinkSync(target.filePath);
          } catch (_) {}
        }
        const updated = clips.filter((c) => c.id !== clipId);
        storageManager.saveVideoClips(updated, true);
        broadcastVideoClipsUpdate(updated);
        return true;
      },
    },
  });

  await remoteServer.applySettings(initialSettings);
}

ipcMain.handle('get-remote-server-status', async () => {
  return getCombinedRemoteStatus();
});

ipcMain.handle('regenerate-remote-pin', async (_event, payload) => {
  const isGuest = payload && payload.type === 'guest';
  const current = storageManager.loadSettings();
  let newPin = RemoteServer.generatePin();

  if (isGuest) {
    if (newPin === String(current.remoteControlPin || remoteServer.pin)) {
      newPin = String(((parseInt(newPin, 10) + 1379) % 9000) + 1000);
    }
    const next = { ...current, remoteGuestPin: newPin };
    storageManager.saveSettings(next, true);
    remoteServer.setGuestPin(newPin);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('settings-sync', next);
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('settings-sync', next);
    }
  } else {
    const next = { ...current, remoteControlPin: newPin };
    storageManager.saveSettings(next, true);
    remoteServer.setPin(newPin);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('settings-sync', next);
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('settings-sync', next);
    }
  }
  return getCombinedRemoteStatus();
});

ipcMain.handle('disconnect-remote-clients', async () => {
  remoteServer.disconnectAllClients('Disconnected from desktop');
  return getCombinedRemoteStatus();
});

ipcMain.handle('set-remote-temp-lock', async (_event, { deviceIds, locked, durationSeconds = 0 }) => {
  remoteServer.setTempLockForDevices(deviceIds, !!locked, Number(durationSeconds) || 0);
  return getCombinedRemoteStatus();
});

ipcMain.handle('set-remote-guest-permissions', async (_event, permissions) => {
  const current = storageManager.loadSettings();
  const nextPerms = {
    ...(current.remoteGuestPermissions || {}),
    ...(permissions || {}),
  };
  const next = { ...current, remoteGuestPermissions: nextPerms };
  storageManager.saveSettings(next, true);
  remoteServer.setGuestDefaultPermissions(nextPerms);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('settings-sync', next);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('settings-sync', next);
  }
  return getCombinedRemoteStatus();
});

ipcMain.handle('set-remote-device-permissions', async (_event, { deviceId, permissions }) => {
  remoteServer.setDevicePermissions(deviceId, permissions);
  return getCombinedRemoteStatus();
});

ipcMain.handle('remove-remote-devices', async (_event, deviceIds) => {
  remoteServer.disconnectDevices(deviceIds, 'Removed from desktop');
  return getCombinedRemoteStatus();
});

ipcMain.handle('start-public-tunnel', async () => {
  const current = storageManager.loadSettings();
  if (current.remoteControlEnabled === false) {
    const enabledSettings = { ...current, remoteControlEnabled: true };
    storageManager.saveSettings(enabledSettings, true);
    await remoteServer.applySettings(enabledSettings);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('settings-sync', enabledSettings);
    }
  } else if (!remoteServer.isRunning) {
    await remoteServer.applySettings(current);
  }
  await tunnelManager.start(remoteServer.port || Number(current.remoteControlPort) || 3940);
  return getCombinedRemoteStatus();
});

ipcMain.handle('stop-public-tunnel', async () => {
  tunnelManager.stop();
  return getCombinedRemoteStatus();
});

ipcMain.handle('clear-remote-activity', async () => {
  remoteServer.clearActivityLog();
  return getCombinedRemoteStatus();
});

function compareSemver(v1, v2) {
  if (!v1 || !v2) return 0;
  const p1 = v1.split('.').map((n) => parseInt(n) || 0);
  const p2 = v2.split('.').map((n) => parseInt(n) || 0);
  for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
    const num1 = p1[i] || 0;
    const num2 = p2[i] || 0;
    if (num1 > num2) return 1;
    if (num1 < num2) return -1;
  }
  return 0;
}
