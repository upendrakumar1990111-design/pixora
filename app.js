/**
 * PIXORA – Hybrid Android Application Controller (web/js/app.js)
 * Real PC & Android Media Loader with Live Image & Video Frame Previews
 */

document.addEventListener('DOMContentLoaded', () => {
    const htmlEl = document.documentElement;
    const topbarTitle = document.getElementById('topbar-title');
    const runtimeBadge = document.getElementById('runtime-badge');
    const timelineContainer = document.getElementById('chronological-timeline');
    const timelineSkeleton = document.getElementById('timeline-skeleton');
    const totalBadge = document.getElementById('photos-total-badge');

    const permTitle = document.getElementById('perm-title');
    const permDesc = document.getElementById('perm-desc');
    const btnGrantPerm = document.getElementById('btn-grant-permission');
    const settingsPermStatus = document.getElementById('settings-perm-status');
    const settingsPermBadge = document.getElementById('settings-perm-badge');

    let allMedia = [];
    let activeFilter = 'all';
    let searchQuery = '';
    const PAGE_SIZE = 36;
    let currentLimit = PAGE_SIZE;

    const isNative = PixoraMediaBridge.isNativeAndroid();
    if (runtimeBadge) {
        runtimeBadge.textContent = isNative ? 'Android Native' : 'PC Live Media';
    }

    /* 1. 4-TAB BOTTOM NAVIGATION */
    const navTabs = document.querySelectorAll('.nav-tab');
    const tabViews = document.querySelectorAll('.tab-view');

    function switchTab(targetId, titleText) {
        tabViews.forEach(view => view.classList.toggle('active', view.id === targetId));
        navTabs.forEach(tab => tab.classList.toggle('active', tab.getAttribute('data-tab') === targetId));
        if (topbarTitle && titleText) topbarTitle.textContent = titleText;
        if (targetId === 'tab-albums' && typeof PixoraAlbums !== 'undefined') {
            PixoraAlbums.renderAlbums(allMedia);
        }
        document.getElementById('main-viewport')?.scrollTo({ top: 0, behavior: 'smooth' });
    }

    navTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            switchTab(tab.getAttribute('data-tab'), tab.getAttribute('data-title'));
        });
    });

    /* 2. DARK / LIGHT THEME ENGINE */
    const btnThemeToggle = document.getElementById('btn-theme-toggle');
    const btnSettingsTheme = document.getElementById('btn-settings-theme');
    const sunIcon = document.querySelector('.icon-sun');
    const moonIcon = document.querySelector('.icon-moon');

    function applyTheme(theme) {
        htmlEl.setAttribute('data-theme', theme);
        localStorage.setItem('pixora_theme', theme);
        if (sunIcon && moonIcon) {
            sunIcon.classList.toggle('hidden', theme === 'light');
            moonIcon.classList.toggle('hidden', theme === 'dark');
        }
    }

    applyTheme(localStorage.getItem('pixora_theme') || 'dark');

    function toggleTheme() {
        const next = htmlEl.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        showToast(`Theme set to ${next === 'dark' ? 'Pixora Dark' : 'Daylight'}`);
    }

    if (btnThemeToggle) btnThemeToggle.addEventListener('click', toggleTheme);
    if (btnSettingsTheme) btnSettingsTheme.addEventListener('click', toggleTheme);

    /* 3. AUTOMATIC MEDIA LOADER (PC & ANDROID) */
    async function initializeMediaLibrary(forceRefresh = false) {
        if (timelineSkeleton && timelineContainer) {
            timelineContainer.classList.add('hidden');
            timelineSkeleton.classList.remove('hidden');
        }

        const permResult = await PixoraMediaBridge.checkAndRequestPermissions();
        updatePermissionUI(permResult);

        allMedia = await PixoraMediaBridge.scanDeviceMedia(forceRefresh);

        if (timelineSkeleton) timelineSkeleton.classList.add('hidden');
        if (timelineContainer) timelineContainer.classList.remove('hidden');

        renderTimeline();
        if (typeof PixoraAlbums !== 'undefined') {
            PixoraAlbums.renderAlbums(allMedia);
        }
    }

    function updatePermissionUI(permResult) {
        if (!permTitle || !permDesc) return;
        permTitle.textContent = isNative ? 'Android MediaStore Connected' : 'Computer Media Auto-Detected';
        permDesc.textContent = permResult.message;
        if (btnGrantPerm) btnGrantPerm.textContent = 'Rescan Now';
        if (settingsPermStatus) settingsPermStatus.textContent = `${permResult.mode} — ${permResult.message}`;
    }

    /* 4. CHRONOLOGICAL TIMELINE RENDERER */
    function renderTimeline() {
        if (!timelineContainer) return;
        timelineContainer.innerHTML = '';

        const filtered = allMedia.filter(item => {
            const isFav = PixoraStorage.isFavoriteUri(item.uri);
            if (activeFilter === 'image' && item.type !== 'image') return false;
            if (activeFilter === 'video' && item.type !== 'video') return false;
            if (activeFilter === 'favorite' && !isFav) return false;

            if (searchQuery) {
                const matchName = item.name.toLowerCase().includes(searchQuery);
                const matchFolder = item.folder.toLowerCase().includes(searchQuery);
                const matchDate = item.dateGroup.toLowerCase().includes(searchQuery);
                return matchName || matchFolder || matchDate;
            }
            return true;
        });

        if (totalBadge) {
            totalBadge.textContent = `${filtered.length} ${filtered.length === 1 ? 'item' : 'items'}`;
        }

        if (filtered.length === 0) {
            timelineContainer.innerHTML = `
                <div class="empty-gallery-box">
                    <h4>No Photos or Videos Found</h4>
                    <p>Place any photo or video inside your computer's Pictures, Videos, Downloads, or Desktop folder and tap Rescan.</p>
                </div>
            `;
            return;
        }

        const visibleItems = filtered.slice(0, currentLimit);
        const groupsMap = new Map();

        visibleItems.forEach(item => {
            if (!groupsMap.has(item.dateGroup)) {
                groupsMap.set(item.dateGroup, []);
            }
            groupsMap.get(item.dateGroup).push(item);
        });

        groupsMap.forEach((groupItems, dateHeading) => {
            const foldersSet = new Set(groupItems.map(i => i.folder));
            const folderSummary = Array.from(foldersSet).slice(0, 3).join(' • ');

            const sectionEl = document.createElement('div');
            sectionEl.className = 'timeline-date-group';

            let tilesHtml = '';
            groupItems.forEach(item => {
                const isFav = PixoraStorage.isFavoriteUri(item.uri);
                const sizeLabel = PixoraMediaBridge.formatFileSize(item.sizeBytes);

                const mediaVisual = item.type === 'video'
                    ? `<video src="${item.thumbUrl}#t=0.5" preload="metadata" muted playsinline style="width:100%;height:100%;object-fit:cover;"></video>`
                    : `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">`;

                tilesHtml += `
                    <div class="media-tile" data-id="${item.id}" data-uri="${item.uri}">
                        ${mediaVisual}
                        <span class="tile-folder-tag">${item.folder}</span>
                        ${item.type === 'video' ? `<span class="tile-video-pill">▶ VIDEO</span>` : ''}
                        <button class="tile-fav-btn ${isFav ? 'active' : ''}" data-fav-uri="${item.uri}" title="Favorite">♥</button>
                        <div class="tile-meta-hover">${sizeLabel}</div>
                    </div>
                `;
            });

            sectionEl.innerHTML = `
                <div class="timeline-date-header">
                    <h3>${dateHeading}</h3>
                    <span>${folderSummary} (${groupItems.length})</span>
                </div>
                <div class="photo-grid">${tilesHtml}</div>
            `;

            timelineContainer.appendChild(sectionEl);
        });

        if (filtered.length > currentLimit) {
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.className = 'btn-secondary btn-load-more';
            loadMoreBtn.textContent = `Load More (${filtered.length - currentLimit} remaining)`;
            loadMoreBtn.addEventListener('click', () => {
                currentLimit += PAGE_SIZE;
                renderTimeline();
            });
            timelineContainer.appendChild(loadMoreBtn);
        }

        timelineContainer.querySelectorAll('.tile-fav-btn').forEach(favBtn => {
            favBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const uri = favBtn.getAttribute('data-fav-uri');
                const nowFav = PixoraStorage.toggleFavoriteUri(uri);
                favBtn.classList.toggle('active', nowFav);
                if (activeFilter === 'favorite') renderTimeline();
                if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
                showToast(nowFav ? 'Added to Favorites ♥' : 'Removed from Favorites');
            });
        });

       timelineContainer.querySelectorAll('.media-tile').forEach((tile, index) => {
            tile.addEventListener('click', (e) => {
                if (e.target.closest('.tile-fav-btn')) return;
                PixoraViewer.openViewer(allMedia, index);
            });
        });
    }

    /* 5. FILTERS, SEARCH & RESCAN */
    const filterChips = document.querySelectorAll('#media-type-chips .filter-chip');
    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.getAttribute('data-filter');
            currentLimit = PAGE_SIZE;
            renderTimeline();
        });
    });

    const searchInput = document.getElementById('photos-search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            searchQuery = e.target.value.trim().toLowerCase();
            currentLimit = PAGE_SIZE;
            renderTimeline();
        });
    }

    async function rescanAll() {
        await initializeMediaLibrary(true);
        showToast(`Scanned device: Found ${allMedia.length} photos & videos`);
    }

    document.getElementById('btn-refresh-media')?.addEventListener('click', rescanAll);
    if (btnGrantPerm) btnGrantPerm.addEventListener('click', rescanAll);
    document.getElementById('btn-clear-cache')?.addEventListener('click', rescanAll);

    window.showToast = function (msg) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const t = document.createElement('div');
        t.className = 'toast';
        t.textContent = msg;
        container.appendChild(t);
        setTimeout(() => t.remove(), 2600);
    };

    window.PixoraApp = {
        refreshUI: () => {
            renderTimeline();
            if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
        }
    };

    initializeMediaLibrary(false);
});