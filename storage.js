/**
 * PIXORA – Storage, Trash Bin & Tactile Audio/Vibration Engine (web/js/storage.js)
 * - Favorites & Custom Albums
 * - Full Trash Bin Storage (Move to Trash, Restore, Empty Trash, Permanent Delete Tracking)
 * - Ultra-Light Web Audio API Touch Sound & Haptic Vibration with Settings Toggles
 */

const PixoraStorage = (() => {
    const FAV_KEY = 'pixora_favorite_uris';
    const CUSTOM_ALBUMS_KEY = 'pixora_custom_albums';
    const RENAMED_MAP_KEY = 'pixora_renamed_items';
    const MOVED_FOLDER_MAP_KEY = 'pixora_moved_folder_map';
    const TRASH_ITEMS_KEY = 'pixora_trash_items_v1';
    const PERM_DELETED_URIS_KEY = 'pixora_perm_deleted_uris_v1';
    const SOUND_ENABLED_KEY = 'pixora_touch_sound_enabled';
    const VIBRATE_ENABLED_KEY = 'pixora_vibrate_enabled';

    let audioCtx = null;
    let lastSoundTime = 0;

    /* ======================================================================
       1. TACTILE TOUCH SOUND & VIBRATION ENGINE (ZERO-LAG WEB AUDIO)
       ====================================================================== */
    function isSoundEnabled() {
        const val = localStorage.getItem(SOUND_ENABLED_KEY);
        return val === null ? true : val === 'true';
    }

    function setSoundEnabled(enabled) {
        localStorage.setItem(SOUND_ENABLED_KEY, String(Boolean(enabled)));
    }

    function isVibrateEnabled() {
        const val = localStorage.getItem(VIBRATE_ENABLED_KEY);
        return val === null ? true : val === 'true';
    }

    function setVibrateEnabled(enabled) {
        localStorage.setItem(VIBRATE_ENABLED_KEY, String(Boolean(enabled)));
    }

    function playTouchFeedback(type = 'tap') {
        // 1. Haptic Vibration
        if (isVibrateEnabled() && navigator.vibrate) {
            try {
                navigator.vibrate(type === 'delete' ? [12, 30, 16] : 8);
            } catch {}
        }

        // 2. Subtle Tactile Tick Sound (Throttled, never plays during scroll)
        if (!isSoundEnabled()) return;
        const now = performance.now();
        if (now - lastSoundTime < 55) return;
        lastSoundTime = now;

        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;
            if (!audioCtx) audioCtx = new AudioContextClass();
            if (audioCtx.state === 'suspended') audioCtx.resume();

            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            const t = audioCtx.currentTime;

            osc.type = 'sine';
            if (type === 'delete') {
                osc.frequency.setValueAtTime(240, t);
                osc.frequency.exponentialRampToValueAtTime(95, t + 0.045);
                gain.gain.setValueAtTime(0.04, t);
                gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start(t);
                osc.stop(t + 0.05);
            } else {
                osc.frequency.setValueAtTime(520, t);
                osc.frequency.exponentialRampToValueAtTime(180, t + 0.022);
                gain.gain.setValueAtTime(0.028, t);
                gain.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start(t);
                osc.stop(t + 0.025);
            }
        } catch {}
    }

    /* ======================================================================
       2. TRASH BIN & PERMANENT DELETION MANAGEMENT
       ====================================================================== */
    function getTrashItems() {
        try {
            return JSON.parse(localStorage.getItem(TRASH_ITEMS_KEY) || '[]');
        } catch {
            return [];
        }
    }

    function saveTrashItems(items) {
        localStorage.setItem(TRASH_ITEMS_KEY, JSON.stringify(items));
    }

    function isTrashedUri(uri) {
        return getTrashItems().some(item => item.uri === uri);
    }

    function moveItemsToTrash(mediaItemsArray) {
        if (!Array.isArray(mediaItemsArray) || mediaItemsArray.length === 0) return [];
        const currentTrash = getTrashItems();
        const existingUris = new Set(currentTrash.map(i => i.uri));
        const moved = [];

        mediaItemsArray.forEach(item => {
            if (!item || !item.uri || existingUris.has(item.uri)) return;
            const trashRecord = {
                ...item,
                trashedAt: Date.now()
            };
            currentTrash.unshift(trashRecord);
            existingUris.add(item.uri);
            moved.push(trashRecord);

            // Sync with PC backend trash folder if running on PC preview server
            if (item.id && String(item.id).startsWith('pc_media_')) {
                fetch('/api/pc-trash', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: item.id, uri: item.uri })
                }).catch(() => {});
            }
        });

        saveTrashItems(currentTrash);
        playTouchFeedback('delete');
        return moved;
    }

    function restoreItemsFromTrash(urisArray) {
        const targetSet = new Set(urisArray);
        const currentTrash = getTrashItems();
        const toRestore = currentTrash.filter(i => targetSet.has(i.uri));
        const remaining = currentTrash.filter(i => !targetSet.has(i.uri));

        toRestore.forEach(item => {
            if (item.id && String(item.id).startsWith('pc_media_')) {
                fetch('/api/pc-restore', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: item.id, uri: item.uri })
                }).catch(() => {});
            }
        });

        saveTrashItems(remaining);
        playTouchFeedback('tap');
        return toRestore;
    }

    function getPermanentlyDeletedUris() {
        try {
            const legacy = JSON.parse(localStorage.getItem('pixora_deleted_media_uris') || '[]');
            const curr = JSON.parse(localStorage.getItem(PERM_DELETED_URIS_KEY) || '[]');
            return Array.from(new Set([...legacy, ...curr]));
        } catch {
            return [];
        }
    }

    function recordPermanentlyDeletedUris(urisArray) {
        const current = new Set(getPermanentlyDeletedUris());
        urisArray.forEach(u => { if (u) current.add(u); });
        localStorage.setItem(PERM_DELETED_URIS_KEY, JSON.stringify(Array.from(current)));
    }

    async function permanentlyDeleteMediaItems(mediaItemsArray) {
        if (!Array.isArray(mediaItemsArray) || mediaItemsArray.length === 0) return false;

        const uris = mediaItemsArray.map(i => i.uri).filter(Boolean);
        const ids = mediaItemsArray.map(i => i.id).filter(Boolean);

        // 1. Native Android Scoped Storage / MediaStore Real File Deletion
        if (window.PixoraMediaBridge && window.PixoraMediaBridge.isNativeAndroid()) {
            const nativeDeleted = await window.PixoraMediaBridge.deleteNativeAndroidFiles(mediaItemsArray);
            if (!nativeDeleted) {
                return false; // User cancelled Android OS delete confirmation dialog
            }
        } else {
            // 2. PC Hard Drive Real File Deletion via Flask API
            try {
                await fetch('/api/pc-permanent-delete', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ids, uris })
                });
            } catch {}
        }

        // Remove from Trash list & record permanent deletion
        const uriSet = new Set(uris);
        const remainingTrash = getTrashItems().filter(i => !uriSet.has(i.uri));
        saveTrashItems(remainingTrash);
        recordPermanentlyDeletedUris(uris);
        playTouchFeedback('delete');
        return true;
    }

    /* ======================================================================
       3. FAVORITES, CUSTOM ALBUMS & RENAME/MOVE OVERRIDES
       ====================================================================== */
    function getFavoriteUris() {
        try {
            return JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
        } catch {
            return [];
        }
    }

    function toggleFavoriteUri(uri) {
        const current = getFavoriteUris();
        const exists = current.includes(uri);
        const updated = exists ? current.filter(u => u !== uri) : [...current, uri];
        localStorage.setItem(FAV_KEY, JSON.stringify(updated));
        playTouchFeedback('tap');
        return !exists;
    }

    function isFavoriteUri(uri) {
        return getFavoriteUris().includes(uri);
    }

    function getCustomAlbums() {
        try {
            return JSON.parse(localStorage.getItem(CUSTOM_ALBUMS_KEY) || '[]');
        } catch {
            return [];
        }
    }

    function saveCustomAlbums(albums) {
        localStorage.setItem(CUSTOM_ALBUMS_KEY, JSON.stringify(albums));
    }

    function createCustomAlbum(albumName) {
        const cleanName = (albumName || '').trim();
        if (!cleanName) return null;

        const albums = getCustomAlbums();
        const existing = albums.find(a => a.name.toLowerCase() === cleanName.toLowerCase());
        if (existing) return existing;

        const newAlbum = {
            id: 'custom_' + Date.now(),
            name: cleanName,
            relativePath: 'Pixora/Albums/' + cleanName,
            isCustom: true,
            createdAt: Date.now(),
            mediaUris: []
        };

        albums.unshift(newAlbum);
        saveCustomAlbums(albums);
        return newAlbum;
    }

    function deleteCustomAlbum(albumId) {
        const albums = getCustomAlbums().filter(a => a.id !== albumId);
        saveCustomAlbums(albums);
    }

    function toggleMediaInCustomAlbum(albumId, mediaUri) {
        const albums = getCustomAlbums();
        const target = albums.find(a => a.id === albumId);
        if (!target) return false;

        const exists = target.mediaUris.includes(mediaUri);
        if (exists) {
            target.mediaUris = target.mediaUris.filter(u => u !== mediaUri);
        } else {
            target.mediaUris.push(mediaUri);
        }
        saveCustomAlbums(albums);
        return !exists;
    }

    function addMediaToCustomAlbum(albumId, mediaUri) {
        const albums = getCustomAlbums();
        const target = albums.find(a => a.id === albumId);
        if (!target) return false;
        if (!target.mediaUris.includes(mediaUri)) {
            target.mediaUris.push(mediaUri);
            saveCustomAlbums(albums);
        }
        return true;
    }

    function getRenamedMap() {
        try {
            return JSON.parse(localStorage.getItem(RENAMED_MAP_KEY) || '{}');
        } catch {
            return {};
        }
    }

    function setRenamedTitle(uri, newName) {
        const clean = (newName || '').trim();
        if (!uri || !clean) return null;
        const map = getRenamedMap();
        map[uri] = clean;
        localStorage.setItem(RENAMED_MAP_KEY, JSON.stringify(map));
        return clean;
    }

    function getRenamedTitle(uri) {
        return getRenamedMap()[uri] || null;
    }

    function getMovedFolderMap() {
        try {
            return JSON.parse(localStorage.getItem(MOVED_FOLDER_MAP_KEY) || '{}');
        } catch {
            return {};
        }
    }

    function setMovedFolder(uri, targetFolderName) {
        if (!uri || !targetFolderName) return;
        const map = getMovedFolderMap();
        map[uri] = targetFolderName;
        localStorage.setItem(MOVED_FOLDER_MAP_KEY, JSON.stringify(map));
    }

    function getMovedFolder(uri) {
        return getMovedFolderMap()[uri] || null;
    }

    const api = {
        isSoundEnabled,
        setSoundEnabled,
        isVibrateEnabled,
        setVibrateEnabled,
        playTouchFeedback,
        getTrashItems,
        isTrashedUri,
        moveItemsToTrash,
        restoreItemsFromTrash,
        getPermanentlyDeletedUris,
        permanentlyDeleteMediaItems,
        getFavoriteUris,
        toggleFavoriteUri,
        isFavoriteUri,
        getCustomAlbums,
        createCustomAlbum,
        deleteCustomAlbum,
        toggleMediaInCustomAlbum,
        addMediaToCustomAlbum,
        setRenamedTitle,
        getRenamedTitle,
        setMovedFolder,
        getMovedFolder
    };

    window.PixoraStorage = api;
    return api;
})();
