import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import type { SoundboardAPI } from '../types';
import { isTauriRuntime } from './mediaUrl';

function createSingleListener(eventName: string, callback: (payload: any) => void): () => void {
  let active = true;
  let unlisten: UnlistenFn | null = null;

  listen(eventName, (event) => {
    if (active) {
      callback(event.payload);
    }
  })
    .then((fn) => {
      if (!active) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch((err) => {
      console.warn(`[TauriBridge] Failed to listen to ${eventName}:`, err);
    });

  return () => {
    active = false;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

// Track single-slot hotkey listeners (mirrors Electron's removeAllListeners behavior)
const singleSlotUnsubscribers = new Map<string, () => void>();

function createReplacedListener(eventName: string, callback: (payload: any) => void): () => void {
  const prev = singleSlotUnsubscribers.get(eventName);
  if (prev) {
    prev();
  }
  const unsub = createSingleListener(eventName, callback);
  singleSlotUnsubscribers.set(eventName, unsub);
  return () => {
    unsub();
    if (singleSlotUnsubscribers.get(eventName) === unsub) {
      singleSlotUnsubscribers.delete(eventName);
    }
  };
}

export function installTauriBridge(): void {
  if (!isTauriRuntime() || window.soundboardAPI) {
    return;
  }

  // Forward native Tauri OS file drag-and-drop events to the React app
  try {
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === 'drop' && Array.isArray(event.payload.paths) && event.payload.paths.length > 0) {
          window.dispatchEvent(
            new CustomEvent('prism-native-files-dropped', {
              detail: { paths: event.payload.paths },
            })
          );
        }
      })
      .catch(() => {});
  } catch {
    // Ignore outside webview context
  }

  const api: SoundboardAPI = {
    // Persistence
    loadSounds: () => invoke('load_sounds'),
    saveSounds: (sounds) => invoke('save_sounds', { sounds }),
    loadPlaylists: async () => {
      try {
        const raw = localStorage.getItem('prism_playlists');
        return raw ? JSON.parse(raw) : [];
      } catch {
        return [];
      }
    },
    savePlaylists: async (playlists) => {
      try {
        localStorage.setItem('prism_playlists', JSON.stringify(playlists));
        return true;
      } catch {
        return false;
      }
    },
    loadSettings: () => invoke('load_settings'),
    saveSettings: (settings) => invoke('save_settings', { settings }),

    // YouTube operations
    searchYouTube: (query) => invoke('search_youtube', { query }),
    getTrendingMusic: () => invoke('get_trending_music'),
    downloadYouTubeAudio: (url, title) => invoke('download_youtube_audio', { url, title: title ?? null }),
    getYouTubePreviewUrl: (url) => invoke('get_youtube_preview_url', { url }),
    getYouTubeAuthStatus: () => invoke('youtube_auth_status'),
    signOutYouTube: () => invoke('youtube_sign_out'),
    importYouTubeCookies: () => invoke('youtube_import_cookies'),

    // Local File import
    selectAudioFiles: () => invoke('select_audio_files'),
    importAudioFilePaths: (filePaths) => invoke('import_audio_file_paths', { filePaths }),
    getFilePathFromDroppedFile: (file) => (file as any)?.path || '',
    selectImageFile: () => invoke('select_image_file'),

    // Global Hotkeys
    registerGlobalHotkey: (hotkey, soundId) => invoke('register_global_hotkey', { hotkey, soundId }),
    unregisterGlobalHotkey: (hotkey) => invoke('unregister_global_hotkey', { hotkey }),
    unregisterAllHotkeys: () => invoke('unregister_all_hotkeys'),

    onGlobalHotkeyTriggered: (callback) =>
      createReplacedListener('hotkey-triggered', (soundId) => callback(soundId)),
    onPanicHotkeyTriggered: (callback) =>
      createReplacedListener('panic-hotkey-triggered', (payload) => callback(payload)),
    onRepeatLastHotkeyTriggered: (callback) =>
      createReplacedListener('repeat-last-hotkey-triggered', () => callback()),
    onOverlayHotkeyTriggered: (callback) =>
      createReplacedListener('overlay-hotkey-triggered', () => callback()),
    onRecordHotkeyTriggered: (callback) =>
      createReplacedListener('record-hotkey-triggered', () => callback()),
    onVideoClipHotkeyTriggered: (callback) =>
      createReplacedListener('video-clip-hotkey-triggered', () => callback()),

    // Audio helper
    readAudioBuffer: (filePath) => invoke('read_audio_buffer', { filePath }),

    // Window Controls & OS
    getDesktopAudioSource: () => invoke('get_desktop_audio_source'),
    getDesktopScreenSources: () => invoke('get_desktop_screen_sources'),
    minimizeWindow: () => {
      invoke('window_minimize').catch(() => {});
    },
    maximizeWindow: () => {
      invoke('window_maximize').catch(() => {});
    },
    closeWindow: () => {
      invoke('window_close').catch(() => {});
    },
    isMaximized: () => invoke('window_is_maximized'),
    openExternal: (url) => {
      invoke('open_external', { url }).catch(() => {});
    },
    openSoundSettings: () => {
      invoke('open_sound_settings').catch(() => {});
    },
    openSoundsDirectory: () => invoke('open_sounds_directory'),
    openDeletedDirectory: () => invoke('open_deleted_directory'),
    loadDeletedSounds: () => invoke('load_deleted_sounds'),
    moveToDeleted: (sound) => invoke('move_to_deleted', { sound }),
    restoreDeletedSound: (soundId) => invoke('restore_deleted_sound', { soundId }),
    permanentlyDeleteSound: (soundId) => invoke('permanently_delete_sound', { soundId }),
    exportSoundboardBackup: (sounds, videoClips) =>
      invoke('export_soundboard_backup', {
        sounds: sounds ?? null,
        videoClips: videoClips ?? null,
      }),
    importSoundboardBackup: () => invoke('import_soundboard_backup'),
    onBackupProgress: (callback) => createSingleListener('backup-progress', callback),
    onStorageRelocationProgress: (callback) =>
      createSingleListener('storage-relocation-progress', callback),
    resetAllAppData: () => invoke('reset_all_app_data'),
    saveRecordedAudio: (data) =>
      invoke('save_recorded_audio', {
        base64Data: data.base64,
        duration: data.duration,
        title: data.title,
      }),
    checkVirtualDriverInstalled: () => invoke('check_virtual_driver_installed'),
    installVirtualDriver: () => invoke('install_virtual_driver'),
    renameVirtualMic: () => invoke('rename_virtual_mic'),
    closeOverlay: () => invoke('close_overlay'),
    showMainWindow: () => invoke('show_main_window'),

    // Updates
    checkAppUpdates: () => invoke('check_app_updates'),
    onStartupUpdateAvailable: (callback) =>
      createSingleListener('startup-update-available', callback),
    downloadAndInstallUpdate: (downloadUrl) =>
      invoke('download_and_install_update', { downloadUrl }),
    onUpdateDownloadProgress: (callback) =>
      createSingleListener('update-download-progress', callback),

    // Inter-Window IPC Events
    sendIpcCommand: (channel, data) => {
      invoke('send_ipc_command', { channel, data: data ?? null }).catch(() => {});
    },
    onIpcCommand: (channel, callback) => createSingleListener(channel, callback),

    // Video Clips & Native GPU Replay Engine APIs
    replayStart: (durationSeconds) =>
      invoke('replay_start', { durationSeconds: durationSeconds ?? null }),
    replayStop: () => invoke('replay_stop'),
    replaySetDuration: (durationSeconds) => invoke('replay_set_duration', { durationSeconds }),
    replaySaveClip: (options) => invoke('replay_save_clip', { options: options ?? null }),
    replaySaveAudioClip: (options) => invoke('replay_save_audio_clip', { options: options ?? null }),
    replayGetStatus: () => invoke('replay_get_status'),
    loadVideoClips: () => invoke('load_video_clips'),
    saveVideoClips: (clips) => invoke('save_video_clips', { clips }),
    saveRecordedVideoClip: (data) => invoke('save_recorded_video_clip', { data }),
    deleteVideoClip: (clipId) => invoke('delete_video_clip', { clipId }),
    renameVideoClip: (clipId, newTitle) => invoke('rename_video_clip', { clipId, newTitle }),
    updateVideoClipGame: (clipId, newGame) => invoke('update_video_clip_game', { clipId, newGame }),
    toggleFavoriteVideoClip: (clipId) => invoke('toggle_favorite_video_clip', { clipId }),
    showItemInFolder: (filePath) => invoke('show_item_in_folder', { filePath }),
    copyFileToClipboard: (filePath) => invoke('copy_file_to_clipboard', { filePath }),
    extractAudioFromVideoClip: (clip) => invoke('extract_audio_from_video_clip', { clip }),
    trimVideoClip: (data) =>
      invoke('trim_video_clip', {
        clipId: data.clipId,
        startSec: data.startSec,
        endSec: data.endSec,
        saveAsNew: data.saveAsNew,
      }),
    getStorageDirectories: () => invoke('get_storage_directories'),
    changeStorageLocation: (newRootPath) => invoke('change_storage_location', { newRootPath }),
    selectStorageFolderDialog: () => invoke('select_storage_folder_dialog'),

    // Mobile Remote Server (LAN Wi-Fi Deck & Public Tunnel)
    getRemoteServerStatus: () => invoke('get_remote_server_status'),
    regenerateRemotePin: () => invoke('regenerate_remote_pin', { payload: null }),
    regenerateGuestPin: () => invoke('regenerate_remote_pin', { payload: { type: 'guest' } }),
    disconnectRemoteClients: () => invoke('disconnect_remote_clients'),
    setRemoteTempLock: (deviceIds, locked, durationSeconds = 0) =>
      invoke('set_remote_temp_lock', { deviceIds, locked, durationSeconds }),
    setRemoteGuestPermissions: (permissions) =>
      invoke('set_remote_guest_permissions', { permissions }),
    setRemoteDevicePermissions: (deviceId, permissions) =>
      invoke('set_remote_device_permissions', { deviceId, permissions }),
    removeRemoteDevices: (deviceIds) => invoke('remove_remote_devices', { deviceIds }),
    startPublicTunnel: () => invoke('start_public_tunnel'),
    stopPublicTunnel: () => invoke('stop_public_tunnel'),
    clearRemoteActivity: () => invoke('clear_remote_activity'),
    onRemoteServerStatusUpdated: (callback) =>
      createSingleListener('remote-server-status-updated', callback),
  };

  window.soundboardAPI = api;
}

// Install synchronously when imported before React renders
installTauriBridge();
