/**
 * PIXORA – Hybrid Local Storage Manager (web/js/storage.js)
 * Phase 3: Favorites + Custom User-Created Albums Persistence
 */

const PixoraStorage = (() => {
    const FAV_KEY = 'pixora_favorite_uris';
    const CUSTOM_ALBUMS_KEY = 'pixora_custom_albums';

    /* ======================================================================
       1. FAVORITES MANAGEMENT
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
        return !exists;
    }

    function isFavoriteUri(uri) {
        return getFavoriteUris().includes(uri);
    }

    /* ======================================================================
       2. CUSTOM USER ALBUMS MANAGEMENT
       ====================================================================== */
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
        const cleanName = albumName.trim();
        if (!cleanName) return null;

        const albums = getCustomAlbums();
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

    return {
        getFavoriteUris,
        toggleFavoriteUri,
        isFavoriteUri,
        getCustomAlbums,
        createCustomAlbum,
        deleteCustomAlbum,
        toggleMediaInCustomAlbum
    };
})();