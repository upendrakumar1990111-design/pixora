/**
 * PIXORA – Native Android MediaStore & PC Auto-Discovery Bridge (web/js/media.js)
 * Automatically detects real photos & videos on both Computer (via Flask API) and Android Phone (via MediaStore/Filesystem).
 */

const PixoraMediaBridge = (() => {
    let cachedMediaList = [];
    let permissionState = 'granted';

    const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'heic'];
    const VIDEO_EXTS = ['mp4', 'webm', 'mkv', '3gp', 'mov'];

    // Standard Android Media Directories scanned on phone
    const ANDROID_MEDIA_FOLDERS = [
        { path: 'DCIM/Camera', label: 'Camera' },
        { path: 'DCIM', label: 'DCIM' },
        { path: 'Pictures/Screenshots', label: 'Screenshots' },
        { path: 'DCIM/Screenshots', label: 'Screenshots' },
        { path: 'Download', label: 'Downloads' },
        { path: 'Pictures/WhatsApp', label: 'WhatsApp Images' },
        { path: 'Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Images', label: 'WhatsApp Images' },
        { path: 'Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Video', label: 'WhatsApp Videos' },
        { path: 'Pictures', label: 'Pictures' },
        { path: 'Movies', label: 'Movies' }
    ];

    function isNativeAndroid() {
        return Boolean(
            window.Capacitor &&
            window.Capacitor.isNativePlatform &&
            window.Capacitor.isNativePlatform()
        );
    }

    /* ======================================================================
       1. PERMISSION HANDLER (PC & ANDROID 10-14+)
       ====================================================================== */
    async function checkAndRequestPermissions() {
        if (!isNativeAndroid()) {
            permissionState = 'granted';
            return {
                state: 'granted',
                mode: 'PC Live Media Scanner',
                message: 'Automatically displaying real photos & videos from your computer (Pictures, Videos, Downloads, Desktop).'
            };
        }

        try {
            if (window.Capacitor.Plugins && window.Capacitor.Plugins.PixoraMediaStore) {
                const res = await window.Capacitor.Plugins.PixoraMediaStore.requestPermissions();
                permissionState = res.state || 'granted';
                return {
                    state: permissionState,
                    mode: 'Android MediaStore API',
                    message: permissionState === 'partial'
                        ? 'Android 14 Partial Access: Showing selected photos & videos.'
                        : 'Full access granted to phone photos and videos.'
                };
            }

            if (window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem) {
                const fsPlugin = window.Capacitor.Plugins.Filesystem;
                let status = await fsPlugin.checkPermissions();

                if (status.publicStorage !== 'granted') {
                    status = await fsPlugin.requestPermissions();
                }

                if (status.publicStorage === 'granted') {
                    permissionState = 'granted';
                    return {
                        state: 'granted',
                        mode: 'Android Storage Bridge',
                        message: 'Automatically displaying photos & videos from your Android device.'
                    };
                } else if (status.publicStorage === 'limited') {
                    permissionState = 'partial';
                    return {
                        state: 'partial',
                        mode: 'Android 14 Partial Access',
                        message: 'Limited access granted. Only selected photos are visible.'
                    };
                } else {
                    permissionState = 'denied';
                    return {
                        state: 'denied',
                        mode: 'Permission Denied',
                        message: 'Please allow Photos & Videos permission in Android Settings.'
                    };
                }
            }

            return { state: 'granted', mode: 'Android Hybrid', message: 'Media access ready.' };
        } catch (err) {
            console.error('Permission error:', err);
            return { state: 'denied', mode: 'Permission Error', message: 'Could not verify Android permissions.' };
        }
    }

    /* ======================================================================
       2. AUTOMATIC SCANNER (REAL PC FILES ON COMPUTER + REAL PHONE FILES ON ANDROID)
       ====================================================================== */
    async function scanDeviceMedia(forceRefresh = false) {
        if (!forceRefresh && cachedMediaList.length > 0) {
            return cachedMediaList;
        }

        // A. RUNNING ON COMPUTER: Fetch real photos/videos from PC hard drive via preview_server.py
        if (!isNativeAndroid()) {
            try {
                const response = await fetch('/api/pc-media');
                if (response.ok) {
                    const data = await response.json();
                    if (data && Array.isArray(data.items) && data.items.length > 0) {
                        cachedMediaList = data.items.map(item => ({
                            ...item,
                            width: item.type === 'video' ? 1920 : 1600,
                            height: item.type === 'video' ? 1080 : 1200,
                            duration: item.type === 'video' ? 'VID' : null,
                            dateGroup: formatDateGroupHeader(item.timestamp)
                        }));
                        return cachedMediaList;
                    }
                }
            } catch (err) {
                console.warn('PC media scan API unavailable:', err);
            }
            cachedMediaList = [];
            return cachedMediaList;
        }

        // B. RUNNING ON ANDROID PHONE APK: Scan real phone folders & MediaStore
        const discoveredItems = [];
        const seenUris = new Set();

        try {
            if (window.Capacitor.Plugins && window.Capacitor.Plugins.PixoraMediaStore) {
                const res = await window.Capacitor.Plugins.PixoraMediaStore.getMedia({ limit: 500 });
                if (res && Array.isArray(res.items)) {
                    cachedMediaList = res.items.map(normalizeNativeItem);
                    return cachedMediaList;
                }
            }

            if (window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem) {
                const fsPlugin = window.Capacitor.Plugins.Filesystem;

                for (const folder of ANDROID_MEDIA_FOLDERS) {
                    try {
                        const result = await fsPlugin.readdir({
                            path: folder.path,
                            directory: 'EXTERNAL_STORAGE'
                        });

                        if (result && Array.isArray(result.files)) {
                            for (const fileInfo of result.files) {
                                const fileName = typeof fileInfo === 'string' ? fileInfo : fileInfo.name;
                                if (!fileName || fileName.startsWith('.')) continue;

                                const ext = fileName.split('.').pop().toLowerCase();
                                const isImg = IMAGE_EXTS.includes(ext);
                                const isVid = VIDEO_EXTS.includes(ext);
                                if (!isImg && !isVid) continue;

                                const fullPath = `${folder.path}/${fileName}`;
                                const rawUri = fileInfo.uri || `file:///storage/emulated/0/${fullPath}`;
                                if (seenUris.has(rawUri)) continue;
                                seenUris.add(rawUri);

                                const webviewUrl = window.Capacitor.convertFileSrc
                                    ? window.Capacitor.convertFileSrc(rawUri)
                                    : rawUri;

                                const timestamp = fileInfo.mtime ? Number(fileInfo.mtime) : Date.now();

                                discoveredItems.push({
                                    id: `android_${folder.label}_${fileName}`,
                                    uri: rawUri,
                                    name: fileName,
                                    folder: folder.label,
                                    relativePath: folder.path,
                                    type: isVid ? 'video' : 'image',
                                    mimeType: isVid ? `video/${ext}` : `image/${ext === 'jpg' ? 'jpeg' : ext}`,
                                    sizeBytes: fileInfo.size || 0,
                                    width: isVid ? 1920 : 3000,
                                    height: isVid ? 1080 : 2000,
                                    duration: isVid ? 'VID' : null,
                                    timestamp: timestamp,
                                    dateGroup: formatDateGroupHeader(timestamp),
                                    thumbUrl: webviewUrl,
                                    fullUrl: webviewUrl
                                });
                            }
                        }
                    } catch (folderErr) {
                        // Skip inaccessible folder
                    }
                }
            }
        } catch (scanErr) {
            console.error('Error scanning Android media:', scanErr);
        }

        discoveredItems.sort((a, b) => b.timestamp - a.timestamp);
        cachedMediaList = discoveredItems;
        return cachedMediaList;
    }

    function normalizeNativeItem(raw) {
        const ts = raw.dateModified ? raw.dateModified * 1000 : Date.now();
        const webUrl = window.Capacitor.convertFileSrc
            ? window.Capacitor.convertFileSrc(raw.contentUri || raw.path)
            : (raw.contentUri || raw.path);

        return {
            id: String(raw.id || raw.contentUri),
            uri: raw.contentUri || raw.path,
            name: raw.displayName || 'Media',
            folder: raw.bucketDisplayName || 'Camera',
            relativePath: raw.relativePath || 'DCIM/Camera',
            type: raw.mediaType === 'video' ? 'video' : 'image',
            mimeType: raw.mimeType || 'image/jpeg',
            sizeBytes: raw.size || 0,
            width: raw.width || 1920,
            height: raw.height || 1080,
            duration: raw.duration ? 'VID' : null,
            timestamp: ts,
            dateGroup: formatDateGroupHeader(ts),
            thumbUrl: raw.thumbnailDataUrl || webUrl,
            fullUrl: webUrl
        };
    }

    function simulateNewCameraCapture() {
        // On PC, clicking the button now triggers a real rescan of computer folders
        return { name: 'Rescanned PC Folders' };
    }

    function formatDateGroupHeader(timestamp) {
        const itemDate = new Date(timestamp);
        const today = new Date();
        const yesterday = new Date();
        yesterday.setDate(today.getDate() - 1);

        if (itemDate.toDateString() === today.toDateString()) return 'Today';
        if (itemDate.toDateString() === yesterday.toDateString()) return 'Yesterday';

        return itemDate.toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
        });
    }

    function formatFileSize(bytes) {
        if (!bytes) return '0 KB';
        const kb = bytes / 1024;
        if (kb < 1024) return `${kb.toFixed(0)} KB`;
        return `${(kb / 1024).toFixed(1)} MB`;
    }

    return {
        isNativeAndroid,
        checkAndRequestPermissions,
        scanDeviceMedia,
        simulateNewCameraCapture,
        formatFileSize
    };
})();