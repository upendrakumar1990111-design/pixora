/**
 * PIXORA – Smart Albums & Device Folder Organizer (web/js/albums.js)
 * Phase 3: MediaStore Bucket Grouping, Live Cover Thumbnails, Sorting, Album Detail View & Custom Albums
 */

const PixoraAlbums = (() => {
    let currentMediaList = [];
    let compiledAlbums = [];
    let sortMode = 'count'; // 'count' | 'date' | 'name'
    let activeAlbumId = null;

    // DOM Elements
    const albumsMainView = document.getElementById('albums-main-view');
    const albumDetailView = document.getElementById('album-detail-view');
    const albumsGrid = document.getElementById('albums-grid');
    const albumsSearchInput = document.getElementById('albums-search-input');
    const btnSortAlbums = document.getElementById('btn-sort-albums');
    const btnNewAlbum = document.getElementById('btn-new-album');

    // Summary Counters
    const statTotalAlbums = document.getElementById('album-stat-total');
    const statDeviceFolders = document.getElementById('album-stat-device');
    const statCustomAlbums = document.getElementById('album-stat-custom');

    // Detail View Elements
    const btnBackAlbums = document.getElementById('btn-back-to-albums');
    const detailAlbumTitle = document.getElementById('detail-album-title');
    const detailAlbumPath = document.getElementById('detail-album-path');
    const detailAlbumStats = document.getElementById('detail-album-stats');
    const detailAlbumGrid = document.getElementById('detail-album-grid');
    const btnManageCustomItems = document.getElementById('btn-manage-custom-items');
    const btnDeleteCustomAlbum = document.getElementById('btn-delete-custom-album');

    // Create Album Modal Elements
    const createModal = document.getElementById('create-album-modal');
    const inputAlbumName = document.getElementById('input-custom-album-name');
    const btnCancelAlbum = document.getElementById('btn-cancel-create-album');
    const btnConfirmAlbum = document.getElementById('btn-confirm-create-album');

    // Pick Photos Modal for Custom Album
    const pickerModal = document.getElementById('album-picker-modal');
    const pickerGrid = document.getElementById('album-picker-grid');
    const btnClosePicker = document.getElementById('btn-close-album-picker');

    /* ======================================================================
       1. BUILD ALBUMS FROM DEVICE MEDIASTORE + FAVORITES + CUSTOM ALBUMS
       ====================================================================== */
    function buildAlbumsData(mediaList) {
        currentMediaList = mediaList || [];
        const albumsList = [];

        // A. Special "Favorites ♥" Virtual Album (if user has favorited items)
        const favUris = PixoraStorage.getFavoriteUris();
        const favItems = currentMediaList.filter(m => favUris.includes(m.uri));
        if (favItems.length > 0) {
            albumsList.push({
                id: 'virtual_favorites',
                name: 'Favorites ♥',
                relativePath: 'Pixora/Favorites',
                isCustom: false,
                isVirtual: true,
                items: favItems,
                count: favItems.length,
                totalBytes: favItems.reduce((sum, i) => sum + (i.sizeBytes || 0), 0),
                latestTimestamp: favItems[0]?.timestamp || Date.now(),
                coverUrl: favItems[0]?.thumbUrl || null
            });
        }

        // B. Device MediaStore Folders (Camera, Screenshots, WhatsApp Images, WhatsApp Videos, Downloads)
        const folderMap = new Map();
        currentMediaList.forEach(item => {
            const folderName = item.folder || 'Other Media';
            if (!folderMap.has(folderName)) {
                folderMap.set(folderName, {
                    id: 'device_' + folderName.toLowerCase().replace(/\s+/g, '_'),
                    name: folderName,
                    relativePath: item.relativePath || folderName,
                    isCustom: false,
                    isVirtual: false,
                    items: [],
                    totalBytes: 0,
                    latestTimestamp: 0,
                    coverUrl: null
                });
            }

            const group = folderMap.get(folderName);
            group.items.push(item);
            group.totalBytes += (item.sizeBytes || 0);
            if (item.timestamp > group.latestTimestamp) {
                group.latestTimestamp = item.timestamp;
                group.coverUrl = item.thumbUrl;
            }
        });

        folderMap.forEach(group => {
            group.count = group.items.length;
            if (!group.coverUrl && group.items[0]) {
                group.coverUrl = group.items[0].thumbUrl;
            }
            albumsList.push(group);
        });

        // C. User-Created Custom Albums
        const customAlbums = PixoraStorage.getCustomAlbums();
        customAlbums.forEach(custom => {
            const matchedItems = currentMediaList.filter(m => custom.mediaUris.includes(m.uri));
            albumsList.push({
                id: custom.id,
                name: custom.name,
                relativePath: custom.relativePath,
                isCustom: true,
                isVirtual: false,
                items: matchedItems,
                count: matchedItems.length,
                totalBytes: matchedItems.reduce((sum, i) => sum + (i.sizeBytes || 0), 0),
                latestTimestamp: matchedItems[0]?.timestamp || custom.createdAt,
                coverUrl: matchedItems[0]?.thumbUrl || null
            });
        });

        // Update Summary Pills
        if (statTotalAlbums) statTotalAlbums.textContent = albumsList.length;
        if (statDeviceFolders) statDeviceFolders.textContent = folderMap.size;
        if (statCustomAlbums) statCustomAlbums.textContent = customAlbums.length;

        compiledAlbums = sortAlbumsArray(albumsList, sortMode);
        return compiledAlbums;
    }

    function sortAlbumsArray(list, mode) {
        return [...list].sort((a, b) => {
            if (mode === 'count') return b.count - a.count;
            if (mode === 'date') return b.latestTimestamp - a.latestTimestamp;
            if (mode === 'name') return a.name.localeCompare(b.name);
            return 0;
        });
    }

    /* ======================================================================
       2. RENDER ALBUMS GRID
       ====================================================================== */
    function renderAlbums(mediaList) {
        if (mediaList) {
            buildAlbumsData(mediaList);
        } else {
            buildAlbumsData(currentMediaList);
        }

        if (!albumsGrid) return;
        albumsGrid.innerHTML = '';

        const query = (albumsSearchInput?.value || '').trim().toLowerCase();

        const filteredAlbums = compiledAlbums.filter(alb => {
            if (!query) return true;
            return alb.name.toLowerCase().includes(query) || alb.relativePath.toLowerCase().includes(query);
        });

        if (filteredAlbums.length === 0) {
            albumsGrid.innerHTML = `
                <div class="empty-gallery-box" style="grid-column: 1 / -1;">
                    <h4>No Albums Found</h4>
                    <p>No folders matched your search query, or tap "+ New Album" to create one.</p>
                </div>
            `;
            return;
        }

        filteredAlbums.forEach(album => {
            const card = document.createElement('div');
            card.className = 'album-card';
            card.setAttribute('data-album-id', album.id);

            const totalSizeStr = PixoraMediaBridge.formatFileSize(album.totalBytes);
            const badgeText = album.isCustom ? 'Custom Album' : album.relativePath;

            const coverMarkup = album.coverUrl
                ? `<img src="${album.coverUrl}" alt="${album.name}" class="album-cover-img" loading="lazy">`
                : `<div class="album-empty-cover">
                       <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                           <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                       </svg>
                       <span>Empty Album</span>
                   </div>`;

            card.innerHTML = `
                <div class="album-cover">
                    ${coverMarkup}
                    <span class="album-badge ${album.isCustom ? 'custom-tag' : ''}">${badgeText}</span>
                    <span class="album-count-pill">${album.count}</span>
                </div>
                <div class="album-meta">
                    <div class="album-title-row">
                        <h4>${album.name}</h4>
                    </div>
                    <span>${album.count} ${album.count === 1 ? 'item' : 'items'} • ${totalSizeStr}</span>
                </div>
            `;

            card.addEventListener('click', () => {
                openAlbumDetail(album.id);
            });

            albumsGrid.appendChild(card);
        });

        // If user is currently viewing an album detail screen, keep it synced
        if (activeAlbumId && albumDetailView && !albumDetailView.classList.contains('hidden')) {
            openAlbumDetail(activeAlbumId);
        }
    }

    /* ======================================================================
       3. OPEN ALBUM DETAIL VIEW (FOLDER CONTENTS)
       ====================================================================== */
    function openAlbumDetail(albumId) {
        const album = compiledAlbums.find(a => a.id === albumId);
        if (!album) return;

        activeAlbumId = albumId;

        if (albumsMainView) albumsMainView.classList.add('hidden');
        if (albumDetailView) albumDetailView.classList.remove('hidden');

        if (detailAlbumTitle) detailAlbumTitle.textContent = album.name;
        if (detailAlbumPath) detailAlbumPath.textContent = album.relativePath;
        if (detailAlbumStats) {
            detailAlbumStats.textContent = `${album.count} ${album.count === 1 ? 'item' : 'items'} • ${PixoraMediaBridge.formatFileSize(album.totalBytes)}`;
        }

        // Show "+ Add / Remove Photos" and "Delete Album" buttons only for Custom User Albums
        if (btnManageCustomItems) {
            btnManageCustomItems.classList.toggle('hidden', !album.isCustom);
        }
        if (btnDeleteCustomAlbum) {
            btnDeleteCustomAlbum.classList.toggle('hidden', !album.isCustom);
        }

        renderAlbumDetailGrid(album);
    }

    function renderAlbumDetailGrid(album) {
        if (!detailAlbumGrid) return;
        detailAlbumGrid.innerHTML = '';

        if (album.items.length === 0) {
            detailAlbumGrid.innerHTML = `
                <div class="empty-gallery-box" style="grid-column: 1 / -1;">
                    <h4>This Album is Empty</h4>
                    <p>${album.isCustom ? 'Tap "+ Add / Remove Photos" above to select photos from your gallery.' : 'No accessible media files in this folder.'}</p>
                </div>
            `;
            return;
        }

        album.items.forEach((item, index) => {
            const isFav = PixoraStorage.isFavoriteUri(item.uri);
            const sizeLabel = PixoraMediaBridge.formatFileSize(item.sizeBytes);

            const mediaVisual = item.type === 'video'
                ? `<video src="${item.thumbUrl}#t=0.5" preload="metadata" muted playsinline></video>`
                : `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">`;

            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `
                ${mediaVisual}
                <span class="tile-folder-tag">${item.dateGroup}</span>
                ${item.type === 'video' ? `<span class="tile-video-pill">▶ VID</span>` : ''}
                <button class="tile-fav-btn ${isFav ? 'active' : ''}" title="Favorite">♥</button>
                <div class="tile-meta-hover">${sizeLabel}</div>
            `;

            const favBtn = tile.querySelector('.tile-fav-btn');
            favBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const nowFav = PixoraStorage.toggleFavoriteUri(item.uri);
                favBtn.classList.toggle('active', nowFav);
                window.showToast(nowFav ? 'Added to Favorites ♥' : 'Removed from Favorites');
                if (window.PixoraApp && window.PixoraApp.refreshUI) {
                    window.PixoraApp.refreshUI();
                }
            });

            // Open Fullscreen Zoom Viewer on Tap inside Album
            tile.addEventListener('click', (e) => {
                if (e.target.closest('.tile-fav-btn')) return;
                if (window.PixoraViewer) {
                    window.PixoraViewer.openViewer(album.items, index);
                }
            });

            detailAlbumGrid.appendChild(tile);
        });
    }

    function closeAlbumDetail() {
        activeAlbumId = null;
        if (albumDetailView) albumDetailView.classList.add('hidden');
        if (albumsMainView) albumsMainView.classList.remove('hidden');
    }

    /* ======================================================================
       4. SORTING, SEARCH & CUSTOM ALBUM CREATION EVENTS
       ====================================================================== */
    function initEvents() {
        if (btnBackAlbums) {
            btnBackAlbums.addEventListener('click', closeAlbumDetail);
        }

        if (albumsSearchInput) {
            albumsSearchInput.addEventListener('input', () => renderAlbums());
        }

        if (btnSortAlbums) {
            btnSortAlbums.addEventListener('click', () => {
                const order = ['count', 'date', 'name'];
                const labels = { count: 'Sort: Count', date: 'Sort: Newest', name: 'Sort: A-Z' };
                const nextIdx = (order.indexOf(sortMode) + 1) % order.length;
                sortMode = order[nextIdx];
                btnSortAlbums.textContent = labels[sortMode];
                compiledAlbums = sortAlbumsArray(compiledAlbums, sortMode);
                renderAlbums();
                window.showToast(`Albums sorted by ${labels[sortMode].replace('Sort: ', '')}`);
            });
        }

        // Open "+ New Album" Modal
        if (btnNewAlbum) {
            btnNewAlbum.addEventListener('click', () => {
                if (createModal) {
                    createModal.classList.remove('hidden');
                    if (inputAlbumName) {
                        inputAlbumName.value = '';
                        inputAlbumName.focus();
                    }
                }
            });
        }

        if (btnCancelAlbum) {
            btnCancelAlbum.addEventListener('click', () => {
                createModal?.classList.add('hidden');
            });
        }

        if (btnConfirmAlbum) {
            btnConfirmAlbum.addEventListener('click', () => {
                const name = (inputAlbumName?.value || '').trim();
                if (!name) {
                    window.showToast('Please enter an album name');
                    return;
                }
                const created = PixoraStorage.createCustomAlbum(name);
                createModal?.classList.add('hidden');
                if (created) {
                    renderAlbums();
                    window.showToast(`Created album "${created.name}"`);
                    openAlbumDetail(created.id);
                }
            });
        }

        // Delete Custom Album
        if (btnDeleteCustomAlbum) {
            btnDeleteCustomAlbum.addEventListener('click', () => {
                if (!activeAlbumId || !activeAlbumId.startsWith('custom_')) return;
                PixoraStorage.deleteCustomAlbum(activeAlbumId);
                closeAlbumDetail();
                renderAlbums();
                window.showToast('Custom album deleted');
            });
        }

        // Manage / Add Photos to Custom Album
        if (btnManageCustomItems) {
            btnManageCustomItems.addEventListener('click', () => {
                openPhotoPickerForCustomAlbum(activeAlbumId);
            });
        }

        if (btnClosePicker) {
            btnClosePicker.addEventListener('click', () => {
                pickerModal?.classList.add('hidden');
                renderAlbums();
            });
        }
    }

    function openPhotoPickerForCustomAlbum(albumId) {
        if (!pickerModal || !pickerGrid) return;
        const customAlbums = PixoraStorage.getCustomAlbums();
        const albumRecord = customAlbums.find(a => a.id === albumId);
        if (!albumRecord) return;

        pickerGrid.innerHTML = '';
        pickerModal.classList.remove('hidden');

        currentMediaList.forEach(item => {
            const isSelected = albumRecord.mediaUris.includes(item.uri);
            const tile = document.createElement('div');
            tile.className = `media-tile picker-tile ${isSelected ? 'selected' : ''}`;
            tile.innerHTML = `
                <img src="${item.thumbUrl}" alt="${item.name}">
                <span class="tile-folder-tag">${item.folder}</span>
                <div class="picker-check">${isSelected ? '✓' : '+'}</div>
            `;

            tile.addEventListener('click', () => {
                const nowIn = PixoraStorage.toggleMediaInCustomAlbum(albumId, item.uri);
                tile.classList.toggle('selected', nowIn);
                const checkEl = tile.querySelector('.picker-check');
                if (checkEl) checkEl.textContent = nowIn ? '✓' : '+';
            });

            pickerGrid.appendChild(tile);
        });
    }

    initEvents();

    return {
        renderAlbums,
        closeAlbumDetail
    };
})();
