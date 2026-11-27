/**
 * PIXORA v4.0 – 4D Liquid Glass Android Gallery Controller (web/js/app.js)
 * - Persistent Light / Dark / System Theme Engine
 * - Multi-Select Gallery Mode with Floating Glass Toolbar
 * - Direct Tool Sub-Action Routing (Image, PDF, QR, EXIF, Vault)
 * - 10-Level Contextual Android Back Navigation Stack
 * - Hardware Performance Optimization & Bouncy Ripple Micro-Interactions
 */

document.addEventListener('DOMContentLoaded', () => {
    const htmlEl = document.documentElement;
    const metaThemeColor = document.getElementById('meta-theme-color');
    const topbarTitle = document.getElementById('topbar-title');
    const runtimeBadge = document.getElementById('runtime-badge');
    const timelineContainer = document.getElementById('chronological-timeline');
    const timelineSkeleton = document.getElementById('timeline-skeleton');
    const totalBadge = document.getElementById('photos-total-badge');

    const permTitle = document.getElementById('perm-title');
    const permDesc = document.getElementById('perm-desc');
    const btnGrantPerm = document.getElementById('btn-grant-permission');
    const settingsPermStatus = document.getElementById('settings-perm-status');

    // Selection Mode UI
    const btnToggleSelectMode = document.getElementById('btn-toggle-select-mode');
    const selectionBar = document.getElementById('selection-action-bar');
    const selectionCountLabel = document.getElementById('selection-count-label');

    // State
    let allMedia = [];
    let hiddenMediaIds = new Set();
    let activeFilter = 'all';
    let searchQuery = '';
    const PAGE_SIZE = 36;
    let currentLimit = PAGE_SIZE;
    let gridColumns = Number(localStorage.getItem('pixora_grid_cols') || 3);

    let selectionMode = false;
    let selectedUris = new Set();

    // Navigation history for Android Back priority #9
    let activeTabId = 'tab-photos';
    let tabHistory = ['tab-photos'];
    let lastBackPressTime = 0;

    const isNative = PixoraMediaBridge.isNativeAndroid();
    if (runtimeBadge) {
        runtimeBadge.textContent = isNative ? 'Android 4D' : '4D Glass';
    }

    /* ======================================================================
       1. LIGHT / DARK / SYSTEM PERSISTENT THEME ENGINE
       ====================================================================== */
    const btnThemeToggle = document.getElementById('btn-theme-toggle');
    const sunIcon = document.querySelector('.icon-sun');
    const moonIcon = document.querySelector('.icon-moon');
    const settingsThemeBadge = document.getElementById('settings-theme-badge');
    const themeSegBtns = document.querySelectorAll('#theme-mode-selector .theme-seg-btn');
    const systemDarkMatcher = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function resolveEffectiveTheme(pref) {
        if (pref === 'system') {
            return (systemDarkMatcher && systemDarkMatcher.matches) ? 'dark' : 'light';
        }
        return pref === 'light' ? 'light' : 'dark';
    }

    function applyThemePreference(pref, announce = false) {
        const cleanPref = ['light', 'dark', 'system'].includes(pref) ? pref : 'dark';
        const effective = resolveEffectiveTheme(cleanPref);

        htmlEl.setAttribute('data-theme', effective);
        htmlEl.setAttribute('data-theme-pref', cleanPref);
        localStorage.setItem('pixora_theme_pref', cleanPref);
        localStorage.setItem('pixora_theme', effective);

        if (metaThemeColor) {
            metaThemeColor.setAttribute('content', effective === 'light' ? '#F7F8FC' : '#080B14');
        }

        if (sunIcon && moonIcon) {
            sunIcon.classList.toggle('hidden', effective === 'light');
            moonIcon.classList.toggle('hidden', effective === 'dark');
        }

        if (settingsThemeBadge) {
            settingsThemeBadge.textContent = cleanPref.toUpperCase();
        }

        themeSegBtns.forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-theme-opt') === cleanPref);
        });

        if (announce) {
            const labels = {
                light: 'White Liquid Glass (Light Mode)',
                dark: 'Futuristic Neon Glass (Dark Mode)',
                system: `System Theme (${effective.toUpperCase()})`
            };
            showToast(`Theme: ${labels[cleanPref]}`);
        }
    }

    // Initialize saved theme
    const savedThemePref = localStorage.getItem('pixora_theme_pref') || localStorage.getItem('pixora_theme') || 'dark';
    applyThemePreference(savedThemePref, false);

    // Listen to OS system theme changes in real time when in 'system' mode
    if (systemDarkMatcher && systemDarkMatcher.addEventListener) {
        systemDarkMatcher.addEventListener('change', () => {
            if ((localStorage.getItem('pixora_theme_pref') || 'dark') === 'system') {
                applyThemePreference('system', false);
            }
        });
    }

    if (btnThemeToggle) {
        btnThemeToggle.addEventListener('click', () => {
            const currentPref = localStorage.getItem('pixora_theme_pref') || 'dark';
            const cycle = { dark: 'light', light: 'system', system: 'dark' };
            applyThemePreference(cycle[currentPref] || 'dark', true);
        });
    }

    themeSegBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            applyThemePreference(btn.getAttribute('data-theme-opt'), true);
        });
    });

    /* ======================================================================
       2. 4-TAB FLOATING GLASS NAVIGATION
       ====================================================================== */
    const navTabs = document.querySelectorAll('.nav-tab');
    const tabViews = document.querySelectorAll('.tab-view');

    function switchTab(targetId, titleText, pushHistory = true) {
        if (!targetId) return;
        tabViews.forEach(view => view.classList.toggle('active', view.id === targetId));
        navTabs.forEach(tab => tab.classList.toggle('active', tab.getAttribute('data-tab') === targetId));

        if (!titleText) {
            const matchingTab = document.querySelector(`.nav-tab[data-tab="${targetId}"]`);
            titleText = matchingTab ? matchingTab.getAttribute('data-title') : 'Photos';
        }
        if (topbarTitle && titleText) topbarTitle.textContent = titleText;

        if (pushHistory && targetId !== activeTabId) {
            tabHistory.push(targetId);
            if (tabHistory.length > 10) tabHistory.shift();
        }
        activeTabId = targetId;

        if (targetId !== 'tab-photos' && selectionMode) {
            setSelectionMode(false);
        }
        if (targetId === 'tab-albums' && typeof PixoraAlbums !== 'undefined') {
            PixoraAlbums.renderAlbums(allMedia);
        }
        if (targetId === 'tab-settings') {
            refreshStorageQuotaBar();
        }
        document.getElementById('main-viewport')?.scrollTo({ top: 0, behavior: 'smooth' });
    }

    navTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            switchTab(tab.getAttribute('data-tab'), tab.getAttribute('data-title'), true);
        });
    });

    /* ======================================================================
       3. MULTI-SELECT MODE & FLOATING GLASS SELECTION BAR
       ====================================================================== */
    function setSelectionMode(enabled) {
        selectionMode = Boolean(enabled);
        if (!selectionMode) {
            selectedUris.clear();
        }
        document.body.classList.toggle('selection-mode-active', selectionMode);
        btnToggleSelectMode?.classList.toggle('active-mode', selectionMode);
        selectionBar?.classList.toggle('hidden', !selectionMode);
        updateSelectionBarUI();
        renderTimeline();
    }

    function updateSelectionBarUI() {
        if (selectionCountLabel) {
            selectionCountLabel.textContent = `${selectedUris.size} selected`;
        }
    }

    function toggleItemSelection(uri, tileEl) {
        if (selectedUris.has(uri)) {
            selectedUris.delete(uri);
            tileEl?.classList.remove('selected-tile');
        } else {
            selectedUris.add(uri);
            tileEl?.classList.add('selected-tile');
        }
        updateSelectionBarUI();
    }

    btnToggleSelectMode?.addEventListener('click', () => {
        if (activeTabId !== 'tab-photos') switchTab('tab-photos', 'Photos');
        setSelectionMode(!selectionMode);
    });

    document.getElementById('btn-cancel-selection')?.addEventListener('click', () => setSelectionMode(false));

    document.getElementById('btn-sel-all')?.addEventListener('click', () => {
        const filtered = getFilteredMedia();
        if (selectedUris.size === filtered.length) {
            selectedUris.clear();
        } else {
            filtered.forEach(m => selectedUris.add(m.uri));
        }
        updateSelectionBarUI();
        renderTimeline();
    });

    document.getElementById('btn-sel-fav')?.addEventListener('click', () => {
        if (selectedUris.size === 0) {
            showToast('Select at least 1 photo first');
            return;
        }
        selectedUris.forEach(uri => {
            if (!PixoraStorage.isFavoriteUri(uri)) {
                PixoraStorage.toggleFavoriteUri(uri);
            }
        });
        showToast(`Marked ${selectedUris.size} item(s) as Favorite ♥`);
        setSelectionMode(false);
    });

    document.getElementById('btn-sel-convert')?.addEventListener('click', () => {
        setSelectionMode(false);
        const convCard = document.querySelector('[data-tool="image-converter"]');
        if (convCard) convCard.click();
    });

    document.getElementById('btn-sel-pdf')?.addEventListener('click', () => {
        setSelectionMode(false);
        if (window.PixoraPDFStudio) window.PixoraPDFStudio.open('img2pdf');
    });

    document.getElementById('btn-sel-delete')?.addEventListener('click', () => {
        if (selectedUris.size === 0) return;
        const count = selectedUris.size;
        allMedia = allMedia.filter(m => !selectedUris.has(m.uri));
        setSelectionMode(false);
        showToast(`Removed ${count} item(s) from current view`);
    });

    /* ======================================================================
       4. AUTOMATIC MEDIASTORE LOADER & TIMELINE RENDERER
       ====================================================================== */
    async function initializeMediaLibrary(forceRefresh = false) {
        if (timelineSkeleton && timelineContainer) {
            timelineContainer.classList.add('hidden');
            timelineSkeleton.classList.remove('hidden');
        }

        const permResult = await PixoraMediaBridge.checkAndRequestPermissions();
        updatePermissionUI(permResult);

        const scanned = await PixoraMediaBridge.scanDeviceMedia(forceRefresh);
        allMedia = scanned.filter(m => !hiddenMediaIds.has(m.id));

        if (timelineSkeleton) timelineSkeleton.classList.add('hidden');
        if (timelineContainer) timelineContainer.classList.remove('hidden');

        renderTimeline();
        if (typeof PixoraAlbums !== 'undefined') {
            PixoraAlbums.renderAlbums(allMedia);
        }
    }

    function updatePermissionUI(permResult) {
        if (!permTitle || !permDesc) return;
        permTitle.textContent = isNative ? 'Android MediaStore Connected' : 'Real Device Media Auto-Detected';
        permDesc.textContent = permResult.message;
        if (btnGrantPerm) btnGrantPerm.textContent = 'Rescan';
        if (settingsPermStatus) settingsPermStatus.textContent = `${permResult.mode} — ${permResult.message}`;
    }

    function getFilteredMedia() {
        return allMedia.filter(item => {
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
    }

    function renderTimeline() {
        if (!timelineContainer) return;
        timelineContainer.innerHTML = '';

        const filtered = getFilteredMedia();

        if (totalBadge) {
            totalBadge.textContent = `${filtered.length} ${filtered.length === 1 ? 'item' : 'items'}`;
        }

        if (filtered.length === 0) {
            timelineContainer.innerHTML = `
                <div class="empty-gallery-box">
                    <h4>No Matching Media Found</h4>
                    <p>Try clearing your search filter or tap Rescan to refresh device folders.</p>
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
                const isSelected = selectedUris.has(item.uri);
                const sizeLabel = PixoraMediaBridge.formatFileSize(item.sizeBytes);

                const mediaVisual = item.type === 'video'
                    ? `<video src="${item.thumbUrl}#t=0.5" preload="metadata" muted playsinline></video>`
                    : `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy" decoding="async">`;

                tilesHtml += `
                    <div class="media-tile ${isSelected ? 'selected-tile' : ''}" data-id="${item.id}" data-uri="${item.uri}">
                        ${mediaVisual}
                        <span class="tile-folder-tag">${item.folder}</span>
                        ${item.type === 'video' ? `<span class="tile-video-pill">▶ VID</span>` : ''}
                        <button class="tile-fav-btn ${isFav ? 'active' : ''}" data-fav-uri="${item.uri}" title="Favorite">♥</button>
                        <div class="tile-select-badge">✓</div>
                        <div class="tile-meta-hover">${sizeLabel}</div>
                    </div>
                `;
            });

            sectionEl.innerHTML = `
                <div class="timeline-date-header">
                    <h3>${dateHeading}</h3>
                    <span>${folderSummary} (${groupItems.length})</span>
                </div>
                <div class="photo-grid" style="grid-template-columns: repeat(${gridColumns}, 1fr);">${tilesHtml}</div>
            `;

            timelineContainer.appendChild(sectionEl);
        });

        if (filtered.length > currentLimit) {
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.className = 'btn-secondary btn-load-more bouncy-press';
            loadMoreBtn.textContent = `Load More (${filtered.length - currentLimit} remaining)`;
            loadMoreBtn.addEventListener('click', () => {
                currentLimit += PAGE_SIZE;
                renderTimeline();
            });
            timelineContainer.appendChild(loadMoreBtn);
        }

        // Bind Favorite Buttons with Sparkle Pop
        timelineContainer.querySelectorAll('.tile-fav-btn').forEach(favBtn => {
            favBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const uri = favBtn.getAttribute('data-fav-uri');
                const nowFav = PixoraStorage.toggleFavoriteUri(uri);
                favBtn.classList.toggle('active', nowFav);
                favBtn.classList.remove('heart-pop');
                void favBtn.offsetWidth;
                favBtn.classList.add('heart-pop');

                if (activeFilter === 'favorite') renderTimeline();
                if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
                showToast(nowFav ? 'Added to Favorites ♥' : 'Removed from Favorites');
            });
        });

        // Bind Media Tile Click & Long-Press Multi-Select
        timelineContainer.querySelectorAll('.media-tile').forEach((tile) => {
            let pressTimer = null;
            const uri = tile.getAttribute('data-uri');
            const clickedId = tile.getAttribute('data-id');

            tile.addEventListener('pointerdown', () => {
                pressTimer = setTimeout(() => {
                    if (!selectionMode) {
                        setSelectionMode(true);
                    }
                    toggleItemSelection(uri, tile);
                }, 480);
            });

            const clearTimer = () => {
                if (pressTimer) {
                    clearTimeout(pressTimer);
                    pressTimer = null;
                }
            };
            tile.addEventListener('pointerup', clearTimer);
            tile.addEventListener('pointercancel', clearTimer);
            tile.addEventListener('pointermove', clearTimer);

            tile.addEventListener('click', (e) => {
                if (e.target.closest('.tile-fav-btn')) return;
                if (selectionMode) {
                    toggleItemSelection(uri, tile);
                    return;
                }
                const idx = visibleItems.findIndex(m => m.id === clickedId);
                if (window.PixoraViewer) {
                    window.PixoraViewer.openViewer(visibleItems, idx !== -1 ? idx : 0);
                }
            });
        });
    }

    /* ======================================================================
       5. DIRECT QUICK-TOOL SUB-ACTION ROUTER (IMAGE / PDF / OTHER)
       ====================================================================== */
    document.querySelectorAll('[data-quick-tool]').forEach(btn => {
        btn.addEventListener('click', () => {
            const action = btn.getAttribute('data-quick-tool');

            switch (action) {
                case 'img-jpg':
                case 'img-png':
                case 'img-webp': {
                    const fmt = action.replace('img-', '');
                    const convTile = document.querySelector('[data-tool="image-converter"]');
                    if (convTile) convTile.click();
                    const fmtSelect = document.getElementById('conv-target-format') || document.querySelector('#converter-modal select');
                    if (fmtSelect) fmtSelect.value = fmt === 'jpg' ? 'image/jpeg' : `image/${fmt}`;
                    break;
                }
                case 'img-compress':
                    window.PixoraPhotoStudio?.open('compress');
                    break;
                case 'img-resize':
                case 'img-crop':
                case 'img-rotate':
                    window.PixoraPhotoStudio?.open('transform');
                    break;
                case 'img-to-pdf':
                    window.PixoraPDFStudio?.open('img2pdf');
                    break;
                case 'pdf-to-jpg':
                case 'pdf-to-png': {
                    window.PixoraPDFStudio?.open('pdf2img');
                    const sel = document.getElementById('pdf2img-format');
                    if (sel) sel.value = action === 'pdf-to-png' ? 'png' : 'jpeg';
                    break;
                }
                case 'pdf-merge':
                    window.PixoraPDFStudio?.open('merge');
                    break;
                case 'pdf-split':
                case 'pdf-extract':
                    window.PixoraPDFStudio?.open('split');
                    break;
                case 'pdf-compress':
                    window.PixoraPDFStudio?.open('utilities');
                    break;
                case 'pdf-rotate':
                    window.PixoraPDFStudio?.open('organize');
                    break;
                case 'qr-gen':
                    window.PixoraQRToolkit?.open();
                    document.querySelector('[data-qrtab="generate"]')?.click();
                    break;
                case 'qr-scan':
                    window.PixoraQRToolkit?.open();
                    document.querySelector('[data-qrtab="scan"]')?.click();
                    break;
                case 'meta-view':
                case 'meta-remove':
                    window.PixoraPhotoStudio?.open('exif');
                    break;
                case 'vault-open':
                    window.PixoraPrivateVault?.open();
                    break;
            }
        });
    });

    /* ======================================================================
       6. CONTEXTUAL ANDROID BACK NAVIGATION (10-LEVEL PRIORITY STACK)
       ======================================================================
       Priority:
       1. Dialog (Create Album / Picker / Gallery Drawers)
       2. Popup (Viewer File Details Sheet)
       3. Search (Active search text or focused search box)
       4. Selection Mode (Multi-select toolbar active)
       5. Photo Viewer (Fullscreen viewer displaying image)
       6. Video Viewer (Fullscreen viewer playing video)
       7. Tool (Converter / PDF Studio / Photo Studio / QR / Private Vault)
       8. Album (Inside Album Detail folder view -> Back to All Albums)
       9. Previous screen (Tab history -> Back to Photos tab)
       10. Exit when appropriate (Double-back confirmation or Capacitor exitApp)
       ====================================================================== */
    function handleContextualAndroidBack() {
        // 1. Check Open Dialogs & Drawers
        const openDialogIds = [
            'pdf-gallery-drawer',
            'ps-gallery-drawer',
            'vault-gallery-drawer',
            'album-picker-modal',
            'create-album-modal'
        ];
        for (const id of openDialogIds) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                el.classList.add('hidden');
                return true;
            }
        }

        // 2. Check Popup / Viewer Info Sheet
        if (window.PixoraViewer && window.PixoraViewer.isInfoSheetOpen && window.PixoraViewer.isInfoSheetOpen()) {
            window.PixoraViewer.closeInfoSheet();
            return true;
        }

        // 3. Check Active Search Input (Photos or Albums)
        const photosSearch = document.getElementById('photos-search-input');
        const albumsSearch = document.getElementById('albums-search-input');
        if (photosSearch && (document.activeElement === photosSearch || photosSearch.value.trim() !== '')) {
            photosSearch.value = '';
            photosSearch.blur();
            searchQuery = '';
            renderTimeline();
            return true;
        }
        if (albumsSearch && (document.activeElement === albumsSearch || albumsSearch.value.trim() !== '')) {
            albumsSearch.value = '';
            albumsSearch.blur();
            if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
            return true;
        }

        // 4. Check Multi-Select Mode
        if (selectionMode) {
            setSelectionMode(false);
            return true;
        }

        // 5 & 6. Check Fullscreen Photo Viewer / Video Viewer
        if (window.PixoraViewer && window.PixoraViewer.isOpen && window.PixoraViewer.isOpen()) {
            window.PixoraViewer.closeViewer();
            return true;
        }

        // 7. Check Open Tool Studios
        const toolModals = [
            'pixora-vault-modal',
            'pixora-qr-modal',
            'pixora-photo-studio-modal',
            'pixora-pdf-studio-modal',
            'converter-modal',
            'pixora-converter-modal'
        ];
        for (const id of toolModals) {
            const modalEl = document.getElementById(id);
            if (modalEl && !modalEl.classList.contains('hidden')) {
                if (id === 'pixora-qr-modal' && window.PixoraQRToolkit) {
                    window.PixoraQRToolkit.close();
                } else {
                    modalEl.classList.add('hidden');
                }
                return true;
            }
        }

        // 8. Check Album Detail View
        const albumDetailView = document.getElementById('album-detail-view');
        if (activeTabId === 'tab-albums' && albumDetailView && !albumDetailView.classList.contains('hidden')) {
            if (typeof PixoraAlbums !== 'undefined' && PixoraAlbums.closeAlbumDetail) {
                PixoraAlbums.closeAlbumDetail();
                return true;
            }
        }

        // 9. Check Previous Screen / Tab History
        if (activeTabId !== 'tab-photos') {
            tabHistory.pop();
            const prevTab = tabHistory.pop() || 'tab-photos';
            switchTab(prevTab, null, true);
            return true;
        }

        // 10. Exit App when on Root Photos Screen (with 2-second double-press safety)
        const now = Date.now();
        if (now - lastBackPressTime < 2000) {
            if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
                window.Capacitor.Plugins.App.exitApp();
            }
            return false;
        } else {
            lastBackPressTime = now;
            showToast('Press Back again to exit PIXORA');
            return true;
        }
    }

    // Bind Capacitor Native Android Back Button, Cordova backbutton & Browser History Popstate
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        try {
            window.Capacitor.Plugins.App.addListener('backButton', () => {
                handleContextualAndroidBack();
            });
        } catch {}
    }

    document.addEventListener('backbutton', (e) => {
        e.preventDefault();
        handleContextualAndroidBack();
    }, false);

    window.history.pushState({ pixoraRoot: true }, '');
    window.addEventListener('popstate', () => {
        const handled = handleContextualAndroidBack();
        if (handled) {
            window.history.pushState({ pixoraRoot: true }, '');
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            handleContextualAndroidBack();
        }
    });

    /* ======================================================================
       7. SETTINGS, STORAGE ANALYZER, GRID DENSITY & FACTORY RESET
       ====================================================================== */
    async function refreshStorageQuotaBar() {
        const txtEl = document.getElementById('settings-storage-text');
        const pctEl = document.getElementById('settings-storage-pct');
        const barEl = document.getElementById('settings-storage-bar');

        if (navigator.storage && navigator.storage.estimate) {
            try {
                const est = await navigator.storage.estimate();
                const usedMB = ((est.usage || 0) / (1024 * 1024)).toFixed(2);
                const quotaGB = ((est.quota || 1073741824) / (1024 * 1024 * 1024)).toFixed(1);
                const pct = Math.min(100, Math.max(5, Math.round(((est.usage || 0) / (est.quota || 1)) * 100)));

                if (txtEl) txtEl.textContent = `Using ${usedMB} MB of ${quotaGB} GB available app sandbox storage`;
                if (pctEl) pctEl.textContent = `${usedMB} MB`;
                if (barEl) barEl.style.width = `${pct}%`;
                return;
            } catch {}
        }
        if (txtEl) txtEl.textContent = `${allMedia.length} media items indexed • 100% On-Device Storage`;
    }

    const colBtns = document.querySelectorAll('#settings-grid-cols [data-cols]');
    function updateColButtonsUI() {
        colBtns.forEach(btn => {
            const c = Number(btn.getAttribute('data-cols'));
            btn.className = c === gridColumns ? 'btn-primary btn-sm bouncy-press' : 'btn-secondary btn-sm bouncy-press';
        });
    }
    updateColButtonsUI();

    colBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            gridColumns = Number(btn.getAttribute('data-cols'));
            localStorage.setItem('pixora_grid_cols', String(gridColumns));
            updateColButtonsUI();
            renderTimeline();
            showToast(`Gallery grid set to ${gridColumns} columns`);
        });
    });

    document.getElementById('btn-factory-reset')?.addEventListener('click', () => {
        if (confirm('Reset all Pixora favorites, custom albums, and Private Vault PIN? (Your device photos will NOT be deleted)')) {
            const currentThemePref = localStorage.getItem('pixora_theme_pref') || 'dark';
            localStorage.clear();
            localStorage.setItem('pixora_theme_pref', currentThemePref);
            indexedDB.deleteDatabase('PixoraPrivateVaultDB');
            indexedDB.deleteDatabase('PixoraLocalDB');
            renderTimeline();
            if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
            showToast('Pixora app data reset complete');
        }
    });

    /* ======================================================================
       8. FILTERS, SEARCH, RIPPLE & 3D TILT MICRO-INTERACTIONS
       ====================================================================== */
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

    // Liquid Ripple & Light Haptic Feedback
    document.addEventListener('pointerdown', (e) => {
        const btn = e.target.closest('button, .tool-tile, .filter-chip, .action-glass-pill');
        if (!btn) return;

        if (navigator.vibrate) {
            try { navigator.vibrate(8); } catch {}
        }

        if (!htmlEl.classList.contains('perf-lite')) {
            const rect = btn.getBoundingClientRect();
            const ripple = document.createElement('span');
            const size = Math.max(rect.width, rect.height);
            ripple.className = 'ripple-wave';
            ripple.style.width = ripple.style.height = `${size}px`;
            ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
            ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
            btn.appendChild(ripple);
            setTimeout(() => ripple.remove(), 560);
        }
    }, { passive: true });

    // Subtle 4D Perspective Tilt on Tool & Album Cards (Desktop & High-Refresh Phones)
    if (!htmlEl.classList.contains('perf-lite')) {
        document.addEventListener('pointermove', (e) => {
            const card = e.target.closest('.tilt-card');
            if (!card) return;
            const rect = card.getBoundingClientRect();
            const x = (e.clientX - rect.left) / rect.width - 0.5;
            const y = (e.clientY - rect.top) / rect.height - 0.5;
            card.style.transform = `perspective(700px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translateZ(4px)`;
        }, { passive: true });

        document.addEventListener('pointerout', (e) => {
            const card = e.target.closest('.tilt-card');
            if (card) card.style.transform = '';
        }, { passive: true });
    }

    window.showToast = function (msg) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const t = document.createElement('div');
        t.className = 'toast';
        t.textContent = msg;
        container.appendChild(t);
        setTimeout(() => t.remove(), 2500);
    };

    window.PixoraApp = {
        refreshUI: () => {
            renderTimeline();
            if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
        },
        removeMediaById: (id) => {
            hiddenMediaIds.add(id);
            allMedia = allMedia.filter(m => m.id !== id);
            renderTimeline();
            if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
        }
    };

    initializeMediaLibrary(false);
});
