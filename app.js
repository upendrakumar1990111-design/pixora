/**
 * PIXORA v5.5 – 120Hz Time-Sliced Gallery & 7-Level Android Back Controller (web/js/app.js)
 * - Instant Startup (<15ms) via Cached Snapshot + Non-Disruptive Delta Background Sync
 * - 120Hz Time-Sliced DOM Renderer (Max 3.5ms JS execution per 8.33ms frame)
 * - Priority Viewport Image Loading (First 15 visible tiles get high priority, offscreen lazy)
 * - Zero-Overhead Scroll Listener & Short-Circuited Pull-to-Refresh
 */

document.addEventListener('DOMContentLoaded', () => {
    const htmlEl = document.documentElement;
    const metaThemeColor = document.getElementById('meta-theme-color');
    const topbarTitle = document.getElementById('topbar-title');
    const runtimeBadge = document.getElementById('runtime-badge');
    const mainViewport = document.getElementById('main-viewport');
    const timelineContainer = document.getElementById('chronological-timeline');
    const timelineSkeleton = document.getElementById('timeline-skeleton');
    const scrollSentinel = document.getElementById('timeline-scroll-sentinel');
    const totalBadge = document.getElementById('photos-total-badge');

    // Header 3-Dot Menu
    const btnHeaderMenu = document.getElementById('btn-header-more-menu');
    const headerMenuPopover = document.getElementById('header-more-menu');
    const menuTrashCount = document.getElementById('menu-trash-count');
    const menuThemeLabel = document.getElementById('menu-theme-label');

    // Pull-to-Refresh
    const ptrIndicator = document.getElementById('ptr-indicator');
    const ptrLabel = document.getElementById('ptr-label');
    const ptrIcon = ptrIndicator?.querySelector('.ptr-icon');

    // Selection Mode
    const selectionBar = document.getElementById('selection-action-bar');
    const selectionCountLabel = document.getElementById('selection-count-label');

    // Trash & Delete Modals
    const trashModal = document.getElementById('trash-folder-modal');
    const trashGrid = document.getElementById('trash-items-grid');
    const trashHeaderCount = document.getElementById('trash-header-count');
    const topTrashBadge = document.getElementById('top-trash-badge');
    const albumsTrashSubtitle = document.getElementById('albums-trash-subtitle');
    const settingsTrashSummary = document.getElementById('settings-trash-summary');
    const deleteConfirmModal = document.getElementById('delete-confirm-modal');

    // State
    let allMedia = [];
    let filteredList = [];
    let renderedCount = 0;
    let targetRenderCount = 0;
    let sliceRafId = null;
    const BATCH_SIZE = 36;
    const FRAME_BUDGET_MS = 3.5; // Leaves >4.8ms per 8.33ms (120Hz) frame for layout & GPU paint

    let activeFilter = 'all';
    let searchQuery = '';
    let gridColumns = Number(localStorage.getItem('pixora_grid_cols') || 3);

    let selectionMode = false;
    let selectedUris = new Set();
    let pendingDeleteItems = [];
    let pendingDeleteCallback = null;

    let activeTabId = 'tab-photos';
    let lastBackPressTime = 0;
    let lastBackHandledTimestamp = 0;

    const isNative = PixoraMediaBridge.isNativeAndroid();
    if (runtimeBadge) {
        runtimeBadge.textContent = isNative ? '120Hz Native' : '120Hz Glass';
    }

    /* ======================================================================
       1. 120Hz SCROLL STATE TRACKER (DISABLES HEAVY SHADOW REPAINTS ON FLING)
       ====================================================================== */
    let scrollIdleTimer = null;
    let isCurrentlyScrolling = false;

    if (mainViewport) {
        mainViewport.addEventListener('scroll', () => {
            if (!isCurrentlyScrolling) {
                isCurrentlyScrolling = true;
                mainViewport.classList.add('is-scrolling');
            }
            clearTimeout(scrollIdleTimer);
            scrollIdleTimer = setTimeout(() => {
                isCurrentlyScrolling = false;
                mainViewport.classList.remove('is-scrolling');
            }, 110);
        }, { passive: true });
    }

    /* ======================================================================
       2. LIGHT / DARK / SYSTEM THEME & TOUCH SOUND/VIBRATION SETTINGS
       ====================================================================== */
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
            metaThemeColor.setAttribute('content', effective === 'light' ? '#F5F7FC' : '#070A12');
        }
        if (settingsThemeBadge) {
            settingsThemeBadge.textContent = cleanPref.toUpperCase();
        }
        if (menuThemeLabel) {
            menuThemeLabel.textContent = `Theme: ${cleanPref.toUpperCase()}`;
        }
        themeSegBtns.forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-theme-opt') === cleanPref);
        });

        if (announce) showToast(`Theme: ${cleanPref.toUpperCase()}`);
    }

    applyThemePreference(localStorage.getItem('pixora_theme_pref') || 'dark', false);

    if (systemDarkMatcher?.addEventListener) {
        systemDarkMatcher.addEventListener('change', () => {
            if ((localStorage.getItem('pixora_theme_pref') || 'dark') === 'system') {
                applyThemePreference('system', false);
            }
        });
    }

    themeSegBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            applyThemePreference(btn.getAttribute('data-theme-opt'), true);
        });
    });

    const btnTouchSound = document.getElementById('btn-toggle-touch-sound');
    const btnVibration = document.getElementById('btn-toggle-vibration');

    function syncFeedbackButtonsUI() {
        const soundOn = PixoraStorage.isSoundEnabled();
        const vibOn = PixoraStorage.isVibrateEnabled();
        if (btnTouchSound) {
            btnTouchSound.classList.toggle('active', soundOn);
            btnTouchSound.textContent = soundOn ? 'ON' : 'OFF';
        }
        if (btnVibration) {
            btnVibration.classList.toggle('active', vibOn);
            btnVibration.textContent = vibOn ? 'ON' : 'OFF';
        }
    }
    syncFeedbackButtonsUI();

    btnTouchSound?.addEventListener('click', () => {
        const next = !PixoraStorage.isSoundEnabled();
        PixoraStorage.setSoundEnabled(next);
        syncFeedbackButtonsUI();
        if (next) PixoraStorage.playTouchFeedback('tap');
        showToast(`Touch sounds ${next ? 'enabled' : 'disabled'}`);
    });

    btnVibration?.addEventListener('click', () => {
        const next = !PixoraStorage.isVibrateEnabled();
        PixoraStorage.setVibrateEnabled(next);
        syncFeedbackButtonsUI();
        if (next) PixoraStorage.playTouchFeedback('tap');
        showToast(`Vibration feedback ${next ? 'enabled' : 'disabled'}`);
    });

    document.addEventListener('click', (e) => {
        if (isCurrentlyScrolling) return;
        const interactive = e.target.closest('button, .nav-tab, .tool-tile, .filter-chip, .action-glass-pill, .album-card, .trash-folder-banner');
        if (interactive) {
            PixoraStorage.playTouchFeedback('tap');
        }
    }, { passive: true });

    /* ======================================================================
       3. TOP-RIGHT 3-DOT (⋮) HEADER MENU
       ====================================================================== */
    function isHeaderMenuOpen() {
        return Boolean(headerMenuPopover && !headerMenuPopover.classList.contains('hidden'));
    }

    function closeHeaderMenu() {
        headerMenuPopover?.classList.add('hidden');
        btnHeaderMenu?.setAttribute('aria-expanded', 'false');
    }

    btnHeaderMenu?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!headerMenuPopover) return;
        const willOpen = headerMenuPopover.classList.contains('hidden');
        headerMenuPopover.classList.toggle('hidden', !willOpen);
        btnHeaderMenu.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', (e) => {
        if (isHeaderMenuOpen() && !e.target.closest('#header-more-menu') && !e.target.closest('#btn-header-more-menu')) {
            closeHeaderMenu();
        }
    });

    document.getElementById('menu-act-select')?.addEventListener('click', () => {
        closeHeaderMenu();
        if (activeTabId !== 'tab-photos') switchTab('tab-photos', 'Photos');
        setSelectionMode(!selectionMode);
    });

    document.getElementById('menu-act-rescan')?.addEventListener('click', () => {
        closeHeaderMenu();
        rescanAll();
    });

    document.getElementById('menu-act-trash')?.addEventListener('click', () => {
        closeHeaderMenu();
        openTrashModal();
    });

    document.getElementById('menu-act-theme')?.addEventListener('click', () => {
        closeHeaderMenu();
        const currentPref = localStorage.getItem('pixora_theme_pref') || 'dark';
        const cycle = { dark: 'light', light: 'system', system: 'dark' };
        applyThemePreference(cycle[currentPref] || 'dark', true);
    });

    document.getElementById('menu-act-vault')?.addEventListener('click', () => {
        closeHeaderMenu();
        window.PixoraPrivateVault?.open();
    });

    document.getElementById('menu-act-converter')?.addEventListener('click', () => {
        closeHeaderMenu();
        window.PixoraConverter?.open();
    });

    document.getElementById('menu-act-settings')?.addEventListener('click', () => {
        closeHeaderMenu();
        switchTab('tab-settings', 'Settings');
    });

    /* ======================================================================
       4. SHORT-CIRCUITED PULL-TO-REFRESH (ZERO OVERHEAD DURING DOWNWARD SCROLL)
       ====================================================================== */
    let ptrStartY = 0;
    let ptrCurrentPull = 0;
    let isPulling = false;
    let isRefreshing = false;

    if (mainViewport && ptrIndicator) {
        mainViewport.addEventListener('touchstart', (e) => {
            if (!isRefreshing && e.touches.length === 1 && mainViewport.scrollTop <= 0) {
                ptrStartY = e.touches[0].clientY;
                isPulling = true;
                ptrCurrentPull = 0;
            } else {
                isPulling = false;
            }
        }, { passive: true });

        mainViewport.addEventListener('touchmove', (e) => {
            if (!isPulling || isRefreshing) return;
            const dy = e.touches[0].clientY - ptrStartY;

            // Immediately abort pull tracking on normal downward scroll so 120Hz scroll has 0 JS cost
            if (dy < 0) {
                isPulling = false;
                if (ptrCurrentPull > 0) {
                    ptrCurrentPull = 0;
                    ptrIndicator.style.height = '0px';
                    ptrIndicator.classList.remove('pulling');
                }
                return;
            }

            if (dy > 12 && mainViewport.scrollTop <= 0) {
                ptrCurrentPull = Math.min(72, Math.round(dy * 0.42));
                ptrIndicator.classList.add('pulling');
                ptrIndicator.style.height = `${ptrCurrentPull}px`;
                if (ptrIcon) ptrIcon.style.transform = `rotate(${ptrCurrentPull * 4}deg)`;
                if (ptrLabel) {
                    ptrLabel.textContent = ptrCurrentPull >= 52 ? 'Release to rescan MediaStore' : 'Pull to rescan MediaStore';
                }
            }
        }, { passive: true });

        mainViewport.addEventListener('touchend', async () => {
            if (!isPulling || isRefreshing) return;
            isPulling = false;

            if (ptrCurrentPull >= 52) {
                isRefreshing = true;
                ptrIndicator.classList.remove('pulling');
                ptrIndicator.classList.add('refreshing');
                ptrIndicator.style.height = '44px';
                if (ptrLabel) ptrLabel.textContent = 'Scanning device MediaStore...';

                await syncMediaInBackground(true);
                showToast(`MediaStore synced (${allMedia.length} items)`);

                setTimeout(() => {
                    ptrIndicator.style.height = '0px';
                    ptrIndicator.classList.remove('refreshing');
                    isRefreshing = false;
                }, 260);
            } else if (ptrCurrentPull > 0) {
                ptrIndicator.style.height = '0px';
                ptrIndicator.classList.remove('pulling');
            }
            ptrCurrentPull = 0;
        }, { passive: true });
    }

    /* ======================================================================
       5. 4-TAB FLOATING GLASS NAVIGATION
       ====================================================================== */
    const navTabs = document.querySelectorAll('.nav-tab');
    const tabViews = document.querySelectorAll('.tab-view');

    function switchTab(targetId, titleText) {
        if (!targetId) return;
        closeHeaderMenu();
        tabViews.forEach(view => view.classList.toggle('active', view.id === targetId));
        navTabs.forEach(tab => tab.classList.toggle('active', tab.getAttribute('data-tab') === targetId));

        if (!titleText) {
            const matchingTab = document.querySelector(`.nav-tab[data-tab="${targetId}"]`);
            titleText = matchingTab ? matchingTab.getAttribute('data-title') : 'Photos';
        }
        if (topbarTitle && titleText) topbarTitle.textContent = titleText;

        activeTabId = targetId;

        if (targetId !== 'tab-photos' && selectionMode) {
            setSelectionMode(false);
        }
        if (targetId === 'tab-albums' && typeof PixoraAlbums !== 'undefined') {
            PixoraAlbums.renderAlbums(allMedia);
            updateTrashBadgesUI();
        }
        if (targetId === 'tab-settings') {
            refreshStorageQuotaBar();
            updateTrashBadgesUI();
        }
        mainViewport?.scrollTo({ top: 0, behavior: 'auto' });
    }

    navTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            switchTab(tab.getAttribute('data-tab'), tab.getAttribute('data-title'));
        });
    });

    /* ======================================================================
       6. IN-PLACE MULTI-SELECT MODE (ZERO RE-RENDERS)
       ====================================================================== */
    function setSelectionMode(enabled) {
        selectionMode = Boolean(enabled);
        document.body.classList.toggle('selection-mode-active', selectionMode);
        selectionBar?.classList.toggle('hidden', !selectionMode);

        if (!selectionMode) {
            selectedUris.clear();
            timelineContainer?.querySelectorAll('.media-tile.selected-tile').forEach(el => {
                el.classList.remove('selected-tile');
            });
        }
        updateSelectionBarUI();
    }

    function updateSelectionBarUI() {
        if (selectionCountLabel) {
            selectionCountLabel.textContent = `${selectedUris.size} selected`;
        }
    }

    function toggleItemSelectionInDOM(uri, tileEl) {
        if (!uri) return;
        if (selectedUris.has(uri)) {
            selectedUris.delete(uri);
            tileEl?.classList.remove('selected-tile');
        } else {
            selectedUris.add(uri);
            tileEl?.classList.add('selected-tile');
        }
        PixoraStorage.playTouchFeedback('tap');
        updateSelectionBarUI();
    }

    document.getElementById('btn-cancel-selection')?.addEventListener('click', () => setSelectionMode(false));

    document.getElementById('btn-sel-all')?.addEventListener('click', () => {
        const selectAll = selectedUris.size < filteredList.length;
        selectedUris.clear();
        if (selectAll) {
            filteredList.forEach(m => selectedUris.add(m.uri));
        }
        timelineContainer?.querySelectorAll('.media-tile').forEach(tile => {
            const u = tile.getAttribute('data-uri');
            tile.classList.toggle('selected-tile', selectedUris.has(u));
        });
        updateSelectionBarUI();
    });

    document.getElementById('btn-sel-fav')?.addEventListener('click', () => {
        if (selectedUris.size === 0) return;
        selectedUris.forEach(uri => {
            if (!PixoraStorage.isFavoriteUri(uri)) {
                PixoraStorage.toggleFavoriteUri(uri);
            }
            syncFavoriteInDOM(uri, true);
        });
        showToast(`Favorited ${selectedUris.size} item(s) ♥`);
        setSelectionMode(false);
    });

    document.getElementById('btn-sel-convert')?.addEventListener('click', () => {
        const selectedImages = allMedia.filter(m => selectedUris.has(m.uri) && m.type === 'image');
        setSelectionMode(false);
        window.PixoraConverter?.open('jpg', selectedImages);
    });

    document.getElementById('btn-sel-pdf')?.addEventListener('click', () => {
        setSelectionMode(false);
        window.PixoraPDFStudio?.open('img2pdf');
    });

    document.getElementById('btn-sel-trash')?.addEventListener('click', () => {
        if (selectedUris.size === 0) return;
        const itemsToTrash = allMedia.filter(m => selectedUris.has(m.uri));
        if (confirm(`Move ${itemsToTrash.length} selected item(s) to PIXORA Trash Folder?`)) {
            PixoraStorage.moveItemsToTrash(itemsToTrash);
            removeMediaInPlace(Array.from(selectedUris));
            setSelectionMode(false);
            showToast(`Moved ${itemsToTrash.length} item(s) to Trash`);
        }
    });

    document.getElementById('btn-sel-delete')?.addEventListener('click', () => {
        if (selectedUris.size === 0) return;
        const itemsToDel = allMedia.filter(m => selectedUris.has(m.uri));
        promptDeleteMedia(itemsToDel, () => {
            setSelectionMode(false);
        });
    });

    /* ======================================================================
       7. INSTANT CACHED BOOT + 120Hz TIME-SLICED TIMELINE RENDERER
       ====================================================================== */
    function computeMediaSignature(list) {
        if (!list || list.length === 0) return 'empty';
        return `${list.length}_${list[0].id}_${list[list.length - 1].id}`;
    }

    function filterAndNormalizeScannedList(rawList) {
        const permDeletedSet = new Set(PixoraStorage.getPermanentlyDeletedUris());
        const trashedSet = new Set(PixoraStorage.getTrashItems().map(i => i.uri));

        return rawList
            .filter(m => !permDeletedSet.has(m.uri) && !trashedSet.has(m.uri))
            .map(m => ({
                ...m,
                name: PixoraStorage.getRenamedTitle(m.uri) || m.name,
                folder: PixoraStorage.getMovedFolder(m.uri) || m.folder
            }));
    }

    function bootGalleryInstantly() {
        // 1. Paint cached photos in <15ms without waiting for MediaStore scan
        const cachedSnapshot = PixoraMediaBridge.getCachedMediaSnapshot();
        if (cachedSnapshot && cachedSnapshot.length > 0) {
            allMedia = filterAndNormalizeScannedList(cachedSnapshot);
            timelineSkeleton?.classList.add('hidden');
            timelineContainer?.classList.remove('hidden');
            rebuildFilteredTimeline();
            updateTrashBadgesUI();
        } else if (timelineSkeleton && timelineContainer) {
            timelineContainer.classList.add('hidden');
            timelineSkeleton.classList.remove('hidden');
        }

        // 2. Run actual MediaStore scan asynchronously off the startup critical path
        setTimeout(() => {
            syncMediaInBackground(false);
        }, 40);
    }

    async function syncMediaInBackground(forceRefresh = false) {
        const prevSig = computeMediaSignature(allMedia);

        const permResult = await PixoraMediaBridge.checkAndRequestPermissions();
        const settingsPermStatus = document.getElementById('settings-perm-status');
        if (settingsPermStatus) {
            settingsPermStatus.textContent = `${permResult.mode} — ${permResult.message}`;
        }

        const scanned = await PixoraMediaBridge.scanDeviceMedia(forceRefresh);
        const normalized = filterAndNormalizeScannedList(scanned);
        const newSig = computeMediaSignature(normalized);

        timelineSkeleton?.classList.add('hidden');
        timelineContainer?.classList.remove('hidden');

        // Only rebuild DOM if media list actually changed or forceRefresh was requested
        if (forceRefresh || prevSig !== newSig || allMedia.length === 0) {
            allMedia = normalized;
            rebuildFilteredTimeline();
            if (typeof PixoraAlbums !== 'undefined' && activeTabId === 'tab-albums') {
                PixoraAlbums.renderAlbums(allMedia);
            }
        }
        updateTrashBadgesUI();
    }

    function computeFilteredMedia() {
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

    function rebuildFilteredTimeline() {
        if (!timelineContainer) return;
        if (sliceRafId) {
            cancelAnimationFrame(sliceRafId);
            sliceRafId = null;
        }

        filteredList = computeFilteredMedia();
        renderedCount = 0;
        targetRenderCount = Math.min(filteredList.length, BATCH_SIZE);
        timelineContainer.innerHTML = '';

        if (totalBadge) {
            totalBadge.textContent = `${filteredList.length}`;
        }

        if (filteredList.length === 0) {
            timelineContainer.innerHTML = `
                <div class="empty-gallery-box">
                    <h4>No Media Found</h4>
                    <p>Pull down from the top or open the (⋮) menu to rescan your device.</p>
                </div>
            `;
            return;
        }

        scheduleTimeSlicedRender();
    }

    function requestNextScrollBatch() {
        if (renderedCount >= filteredList.length && targetRenderCount >= filteredList.length) return;
        targetRenderCount = Math.min(filteredList.length, targetRenderCount + BATCH_SIZE);
        scheduleTimeSlicedRender();
    }

    /**
     * 120Hz Time-Sliced DOM Scheduler:
     * Processes tiles in micro-slices capped at 3.5ms per animation frame so the main thread
     * never blocks an 8.33ms 120Hz frame during fast scrolling.
     */
    function scheduleTimeSlicedRender() {
        if (sliceRafId) return;
        sliceRafId = requestAnimationFrame(processRenderSlice);
    }

    function processRenderSlice() {
        sliceRafId = null;
        if (!timelineContainer || renderedCount >= targetRenderCount) return;

        const sliceStart = performance.now();
        let lastDateKey = null;
        let currentGridEl = null;
        let currentCountEl = null;

        while (renderedCount < targetRenderCount) {
            const item = filteredList[renderedCount];
            const itemIndex = renderedCount;
            renderedCount++;

            if (item.dateGroup !== lastDateKey) {
                lastDateKey = item.dateGroup;
                let dateSection = timelineContainer.querySelector(`.timeline-date-group[data-date="${CSS.escape(item.dateGroup)}"]`);

                if (!dateSection) {
                    dateSection = document.createElement('div');
                    dateSection.className = 'timeline-date-group';
                    dateSection.setAttribute('data-date', item.dateGroup);
                    dateSection.innerHTML = `
                        <div class="timeline-date-header">
                            <h3>${item.dateGroup}</h3>
                            <span class="date-group-count">0</span>
                        </div>
                        <div class="photo-grid" style="grid-template-columns: repeat(${gridColumns}, 1fr);"></div>
                    `;
                    timelineContainer.appendChild(dateSection);
                }
                currentGridEl = dateSection.querySelector('.photo-grid');
                currentCountEl = dateSection.querySelector('.date-group-count');
            }

            if (currentCountEl) {
                currentCountEl.textContent = String(Number(currentCountEl.textContent || 0) + 1);
            }

            const isFav = PixoraStorage.isFavoriteUri(item.uri);
            const isSelected = selectedUris.has(item.uri);
            const isAboveFold = itemIndex < 15;

            const tile = document.createElement('div');
            tile.className = `media-tile ${isSelected ? 'selected-tile' : ''}`;
            tile.setAttribute('data-id', item.id);
            tile.setAttribute('data-uri', item.uri);

            if (item.type === 'video') {
                const vid = document.createElement('video');
                vid.src = `${item.thumbUrl}#t=0.4`;
                vid.preload = isAboveFold ? 'metadata' : 'none';
                vid.muted = true;
                vid.playsInline = true;
                vid.className = 'thumb-loaded';
                tile.appendChild(vid);

                const pill = document.createElement('span');
                pill.className = 'tile-video-pill';
                pill.textContent = `▶ ${item.duration || 'VIDEO'}`;
                tile.appendChild(pill);
            } else {
                const img = document.createElement('img');
                img.alt = item.name;
                img.decoding = 'async';
                img.loading = isAboveFold ? 'eager' : 'lazy';
                if (isAboveFold) img.setAttribute('fetchpriority', 'high');

                img.onload = () => {
                    img.classList.add('thumb-loaded');
                };
                img.src = item.thumbUrl;
                tile.appendChild(img);

                // Request lightweight 360x360 native cached thumbnail on Android
                if (isNative && !item.hasCachedThumb) {
                    PixoraMediaBridge.requestNativeThumbnail(item, img);
                }
            }

            const favBtn = document.createElement('button');
            favBtn.className = `tile-fav-btn ${isFav ? 'active' : ''}`;
            favBtn.setAttribute('data-fav-uri', item.uri);
            favBtn.title = 'Favorite';
            favBtn.textContent = '♥';
            tile.appendChild(favBtn);

            const selBadge = document.createElement('div');
            selBadge.className = 'tile-select-badge';
            selBadge.textContent = '✓';
            tile.appendChild(selBadge);

            currentGridEl.appendChild(tile);

            // Yield to browser compositor if 3.5ms frame budget reached
            if (performance.now() - sliceStart >= FRAME_BUDGET_MS) {
                break;
            }
        }

        if (renderedCount < targetRenderCount) {
            scheduleTimeSlicedRender();
        }
    }

    if ('IntersectionObserver' in window && scrollSentinel) {
        const io = new IntersectionObserver((entries) => {
            if (entries[0]?.isIntersecting && targetRenderCount < filteredList.length) {
                requestNextScrollBatch();
            }
        }, { root: mainViewport, rootMargin: '480px' });
        io.observe(scrollSentinel);
    }

    // Delegated Grid Event Listener
    let longPressTimer = null;
    let longPressTriggered = false;
    let downX = 0;
    let downY = 0;

    if (timelineContainer) {
        timelineContainer.addEventListener('pointerdown', (e) => {
            const tile = e.target.closest('.media-tile');
            if (!tile || e.target.closest('.tile-fav-btn')) return;

            downX = e.clientX;
            downY = e.clientY;
            longPressTriggered = false;
            const uri = tile.getAttribute('data-uri');

            longPressTimer = setTimeout(() => {
                longPressTriggered = true;
                if (!selectionMode) setSelectionMode(true);
                toggleItemSelectionInDOM(uri, tile);
            }, 430);
        }, { passive: true });

        timelineContainer.addEventListener('pointermove', (e) => {
            if (longPressTimer && (Math.abs(e.clientX - downX) > 10 || Math.abs(e.clientY - downY) > 10)) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        }, { passive: true });

        const cancelLongPress = () => {
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        };
        timelineContainer.addEventListener('pointerup', cancelLongPress, { passive: true });
        timelineContainer.addEventListener('pointercancel', cancelLongPress, { passive: true });

        timelineContainer.addEventListener('click', (e) => {
            if (longPressTriggered) {
                longPressTriggered = false;
                return;
            }

            const favBtn = e.target.closest('.tile-fav-btn');
            if (favBtn) {
                e.stopPropagation();
                const uri = favBtn.getAttribute('data-fav-uri');
                const nowFav = PixoraStorage.toggleFavoriteUri(uri);
                syncFavoriteInDOM(uri, nowFav);
                return;
            }

            const tile = e.target.closest('.media-tile');
            if (!tile) return;

            const uri = tile.getAttribute('data-uri');
            const clickedId = tile.getAttribute('data-id');

            if (selectionMode) {
                toggleItemSelectionInDOM(uri, tile);
                return;
            }

            PixoraStorage.playTouchFeedback('tap');
            const idx = filteredList.findIndex(m => m.id === clickedId);
            window.PixoraViewer?.openViewer(filteredList, idx !== -1 ? idx : 0);
        });
    }

    function syncFavoriteInDOM(uri, isFav) {
        if (!timelineContainer) return;
        const favBtn = timelineContainer.querySelector(`.tile-fav-btn[data-fav-uri="${CSS.escape(uri)}"]`);
        if (favBtn) {
            favBtn.classList.toggle('active', isFav);
            favBtn.classList.remove('heart-pop');
            requestAnimationFrame(() => favBtn.classList.add('heart-pop'));
        }
        if (activeFilter === 'favorite' && !isFav) {
            removeTileNodeFromDOM(uri);
        }
    }

    function removeTileNodeFromDOM(uri) {
        if (!timelineContainer) return;
        const tile = timelineContainer.querySelector(`.media-tile[data-uri="${CSS.escape(uri)}"]`);
        if (tile) {
            const dateGroup = tile.closest('.timeline-date-group');
            tile.remove();
            if (dateGroup) {
                const remainingTiles = dateGroup.querySelectorAll('.media-tile').length;
                if (remainingTiles === 0) {
                    dateGroup.remove();
                } else {
                    const cntEl = dateGroup.querySelector('.date-group-count');
                    if (cntEl) cntEl.textContent = String(remainingTiles);
                }
            }
        }
    }

    function removeMediaInPlace(urisArray) {
        const uriSet = new Set(urisArray);
        allMedia = allMedia.filter(m => !uriSet.has(m.uri));
        filteredList = filteredList.filter(m => !uriSet.has(m.uri));

        urisArray.forEach(u => removeTileNodeFromDOM(u));

        if (totalBadge) totalBadge.textContent = `${filteredList.length}`;
        if (filteredList.length === 0) rebuildFilteredTimeline();

        updateTrashBadgesUI();
        if (typeof PixoraAlbums !== 'undefined' && activeTabId === 'tab-albums') {
            PixoraAlbums.renderAlbums(allMedia);
        }
    }

    /* ======================================================================
       8. DELETE & TRASH FOLDER SYSTEM
       ====================================================================== */
    function promptDeleteMedia(itemsArray, onComplete) {
        if (!Array.isArray(itemsArray) || itemsArray.length === 0) return;
        pendingDeleteItems = itemsArray;
        pendingDeleteCallback = onComplete || null;

        const titleEl = document.getElementById('delete-dialog-title');
        const descEl = document.getElementById('delete-dialog-desc');

        if (itemsArray.length === 1) {
            if (titleEl) titleEl.textContent = `Delete "${itemsArray[0].name}"?`;
            if (descEl) descEl.textContent = 'Move to the PIXORA Trash Folder so you can restore it later, or permanently delete the file from your device.';
        } else {
            if (titleEl) titleEl.textContent = `Delete ${itemsArray.length} Selected Items?`;
            if (descEl) descEl.textContent = `Choose whether to move these ${itemsArray.length} files to Trash or permanently delete them from your device.`;
        }

        deleteConfirmModal?.classList.remove('hidden');
    }

    function closeDeleteDialog() {
        deleteConfirmModal?.classList.add('hidden');
        pendingDeleteItems = [];
        pendingDeleteCallback = null;
    }

    document.getElementById('btn-cancel-delete-dialog')?.addEventListener('click', closeDeleteDialog);

    document.getElementById('btn-confirm-move-trash')?.addEventListener('click', () => {
        if (pendingDeleteItems.length === 0) return;
        const items = [...pendingDeleteItems];
        const cb = pendingDeleteCallback;
        closeDeleteDialog();

        PixoraStorage.moveItemsToTrash(items);
        removeMediaInPlace(items.map(i => i.uri));
        if (cb) cb();
        showToast(`Moved ${items.length} item(s) to Trash 🗑️`);
    });

    document.getElementById('btn-confirm-perm-delete')?.addEventListener('click', async () => {
        if (pendingDeleteItems.length === 0) return;
        const items = [...pendingDeleteItems];
        const cb = pendingDeleteCallback;

        const label = items.length === 1 ? `"${items[0].name}"` : `${items.length} files`;
        if (!confirm(`Permanently delete ${label} from your device storage? This action cannot be undone.`)) {
            return;
        }

        closeDeleteDialog();
        const deletedOk = await PixoraStorage.permanentlyDeleteMediaItems(items);
        if (deletedOk) {
            removeMediaInPlace(items.map(i => i.uri));
            if (cb) cb();
            showToast(`Permanently deleted ${label}`);
        } else {
            showToast('Deletion cancelled');
        }
    });

    function updateTrashBadgesUI() {
        const trashList = PixoraStorage.getTrashItems();
        const count = trashList.length;
        const totalBytes = trashList.reduce((sum, i) => sum + (i.sizeBytes || 0), 0);
        const sizeStr = PixoraMediaBridge.formatFileSize(totalBytes);

        if (topTrashBadge) {
            topTrashBadge.textContent = String(count);
            topTrashBadge.classList.toggle('hidden', count === 0);
        }
        if (menuTrashCount) {
            menuTrashCount.textContent = String(count);
        }
        if (albumsTrashSubtitle) {
            albumsTrashSubtitle.textContent = count === 0
                ? 'Trash is empty • Deleted photos appear here'
                : `${count} ${count === 1 ? 'item' : 'items'} (${sizeStr}) • Tap to restore or permanently delete`;
        }
        if (settingsTrashSummary) {
            settingsTrashSummary.textContent = `${count} ${count === 1 ? 'item' : 'items'} currently in Trash (${sizeStr})`;
        }
        if (trashHeaderCount) {
            trashHeaderCount.textContent = `${count} ${count === 1 ? 'item' : 'items'} • ${sizeStr}`;
        }
    }

    function openTrashModal() {
        if (!trashModal) return;
        trashModal.classList.remove('hidden');
        renderTrashGrid();
    }

    function closeTrashModal() {
        trashModal?.classList.add('hidden');
    }

    function isTrashModalOpen() {
        return Boolean(trashModal && !trashModal.classList.contains('hidden'));
    }

    function renderTrashGrid() {
        updateTrashBadgesUI();
        if (!trashGrid) return;
        const trashList = PixoraStorage.getTrashItems();

        if (trashList.length === 0) {
            trashGrid.innerHTML = `
                <div class="empty-gallery-box" style="grid-column: 1 / -1;">
                    <h4>Trash Folder is Empty</h4>
                    <p>Photos you move to Trash can be restored or permanently deleted from here.</p>
                </div>
            `;
            return;
        }

        trashGrid.innerHTML = '';
        const fragment = document.createDocumentFragment();

        trashList.forEach(item => {
            const card = document.createElement('div');
            card.className = 'trash-card';
            const sizeLabel = PixoraMediaBridge.formatFileSize(item.sizeBytes);

            const mediaHtml = item.type === 'video'
                ? `<video src="${item.thumbUrl}#t=0.4" preload="metadata" muted playsinline class="thumb-loaded"></video>`
                : `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy" decoding="async" class="thumb-loaded">`;

            card.innerHTML = `
                <div class="trash-card-media">${mediaHtml}</div>
                <div class="trash-card-info">
                    <strong title="${item.name}">${item.name}</strong>
                    <span style="font-size:0.66rem;color:var(--text-muted);">${item.folder || 'Gallery'} • ${sizeLabel}</span>
                    <div class="trash-card-actions">
                        <button class="btn-secondary btn-sm bouncy-press" data-trash-act="restore">Restore</button>
                        <button class="btn-danger btn-sm bouncy-press" data-trash-act="delete">Delete</button>
                    </div>
                </div>
            `;

            card.querySelector('[data-trash-act="restore"]').addEventListener('click', () => {
                const restored = PixoraStorage.restoreItemsFromTrash([item.uri]);
                if (restored.length > 0) {
                    allMedia.unshift(restored[0]);
                    allMedia.sort((a, b) => b.timestamp - a.timestamp);
                    rebuildFilteredTimeline();
                    renderTrashGrid();
                    showToast(`Restored "${item.name}" to Gallery`);
                }
            });

            card.querySelector('[data-trash-act="delete"]').addEventListener('click', async () => {
                if (!confirm(`Permanently delete "${item.name}" from your device? This cannot be undone.`)) return;
                const ok = await PixoraStorage.permanentlyDeleteMediaItems([item]);
                if (ok) {
                    renderTrashGrid();
                    showToast(`Permanently deleted "${item.name}"`);
                }
            });

            fragment.appendChild(card);
        });

        trashGrid.appendChild(fragment);
    }

    document.getElementById('btn-open-trash-albums')?.addEventListener('click', openTrashModal);
    document.getElementById('btn-open-trash-settings')?.addEventListener('click', openTrashModal);
    document.getElementById('btn-close-trash-modal')?.addEventListener('click', closeTrashModal);

    document.getElementById('btn-trash-restore-all')?.addEventListener('click', () => {
        const trashList = PixoraStorage.getTrashItems();
        if (trashList.length === 0) return;
        const restored = PixoraStorage.restoreItemsFromTrash(trashList.map(i => i.uri));
        allMedia.push(...restored);
        allMedia.sort((a, b) => b.timestamp - a.timestamp);
        rebuildFilteredTimeline();
        renderTrashGrid();
        showToast(`Restored all ${restored.length} item(s)`);
    });

    document.getElementById('btn-trash-delete-all')?.addEventListener('click', async () => {
        const trashList = PixoraStorage.getTrashItems();
        if (trashList.length === 0) {
            showToast('Trash is already empty');
            return;
        }
        if (!confirm(`Permanently delete all ${trashList.length} item(s) in Trash from your device? This action cannot be undone.`)) {
            return;
        }
        const ok = await PixoraStorage.permanentlyDeleteMediaItems(trashList);
        if (ok) {
            renderTrashGrid();
            showToast(`Emptied Trash (${trashList.length} files permanently deleted)`);
        }
    });

    /* ======================================================================
       9. DIRECT QUICK-TOOL SUB-ACTION ROUTER
       ====================================================================== */
    document.querySelectorAll('[data-quick-tool]').forEach(btn => {
        btn.addEventListener('click', () => {
            const action = btn.getAttribute('data-quick-tool');
            switch (action) {
                case 'img-jpg':
                case 'img-jpeg':
                case 'img-png':
                case 'img-webp':
                case 'img-bmp': {
                    const ext = action.replace('img-', '');
                    window.PixoraConverter?.open(ext);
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
       10. STRICT 7-LEVEL ANDROID HARDWARE & GESTURE BACK NAVIGATION ENGINE
       ====================================================================== */
    function handleContextualAndroidBack() {
        const now = Date.now();
        if (now - lastBackHandledTimestamp < 160) {
            return true;
        }
        lastBackHandledTimestamp = now;

        // LEVEL 1: Open Menus, Dialogs, Sub-Drawers & Active Search
        if (isHeaderMenuOpen()) {
            closeHeaderMenu();
            return true;
        }
        if (window.PixoraPhotoStudio?.isMenuOpen?.()) {
            window.PixoraPhotoStudio.closeMenu();
            return true;
        }
        if (window.PixoraPhotoStudio?.isExitConfirmOpen?.()) {
            window.PixoraPhotoStudio.closeExitConfirm();
            return true;
        }
        if (deleteConfirmModal && !deleteConfirmModal.classList.contains('hidden')) {
            closeDeleteDialog();
            return true;
        }
        if (window.PixoraViewer?.isActionDialogOpen?.()) {
            window.PixoraViewer.closeActionDialog();
            return true;
        }
        if (window.PixoraViewer?.isOppoMenuOpen?.()) {
            window.PixoraViewer.closeOppoMenu();
            return true;
        }
        if (window.PixoraViewer?.isInfoSheetOpen?.()) {
            window.PixoraViewer.closeInfoSheet();
            return true;
        }

        const openSubDialogs = [
            'conv-gallery-drawer',
            'pdf-gallery-drawer',
            'ps-gallery-drawer',
            'vault-gallery-drawer',
            'album-picker-modal',
            'create-album-modal'
        ];
        for (const id of openSubDialogs) {
            const el = document.getElementById(id);
            if (el && !el.classList.contains('hidden')) {
                el.classList.add('hidden');
                return true;
            }
        }

        const photosSearch = document.getElementById('photos-search-input');
        const albumsSearch = document.getElementById('albums-search-input');
        if (photosSearch && (document.activeElement === photosSearch || photosSearch.value.trim() !== '')) {
            photosSearch.value = '';
            photosSearch.blur();
            searchQuery = '';
            rebuildFilteredTimeline();
            return true;
        }
        if (albumsSearch && (document.activeElement === albumsSearch || albumsSearch.value.trim() !== '')) {
            albumsSearch.value = '';
            albumsSearch.blur();
            if (typeof PixoraAlbums !== 'undefined') PixoraAlbums.renderAlbums(allMedia);
            return true;
        }

        // LEVEL 2: Selection Mode
        if (selectionMode) {
            setSelectionMode(false);
            return true;
        }

        // LEVEL 3: Photo / Video Viewer
        if (window.PixoraViewer?.isOpen?.()) {
            window.PixoraViewer.closeViewer();
            return true;
        }

        // LEVEL 4: Tools and Subpages
        if (window.PixoraPhotoStudio?.isOpen?.()) {
            window.PixoraPhotoStudio.requestClose();
            return true;
        }
        if (window.PixoraConverter?.isOpen?.()) {
            window.PixoraConverter.close();
            return true;
        }
        if (isTrashModalOpen()) {
            closeTrashModal();
            return true;
        }
        const toolModalIds = [
            'pixora-vault-modal',
            'pixora-qr-modal',
            'pixora-photo-studio-modal',
            'pixora-pdf-studio-modal',
            'pixora-converter-modal',
            'converter-modal'
        ];
        for (const id of toolModalIds) {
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

        // LEVEL 5: Albums and Folders
        const albumDetailView = document.getElementById('album-detail-view');
        if (activeTabId === 'tab-albums' && albumDetailView && !albumDetailView.classList.contains('hidden')) {
            if (typeof PixoraAlbums !== 'undefined' && PixoraAlbums.closeAlbumDetail) {
                PixoraAlbums.closeAlbumDetail();
                return true;
            }
        }

        // LEVEL 6: Settings and Other Pages
        if (activeTabId !== 'tab-photos') {
            switchTab('tab-photos', 'Photos');
            return true;
        }

        // LEVEL 7: Exit App from Home
        if (now - lastBackPressTime < 2000) {
            window.Capacitor?.Plugins?.App?.exitApp?.();
            return false;
        } else {
            lastBackPressTime = now;
            showToast('Press Back again to exit PIXORA');
            return true;
        }
    }

    if (window.Capacitor?.Plugins?.App) {
        try {
            window.Capacitor.Plugins.App.removeAllListeners?.();
            window.Capacitor.Plugins.App.addListener('backButton', () => {
                handleContextualAndroidBack();
            });
        } catch {}
    }

    document.addEventListener('backbutton', (e) => {
        e.preventDefault();
        handleContextualAndroidBack();
    }, false);

    function armHistoryBackTrap() {
        try {
            window.history.pushState({ pixoraBackTrap: true }, '');
        } catch {}
    }
    armHistoryBackTrap();

    window.addEventListener('popstate', () => {
        const stayInApp = handleContextualAndroidBack();
        if (stayInApp) {
            armHistoryBackTrap();
        }
    });

    document.addEventListener('pointerdown', () => {
        if (!window.history.state || !window.history.state.pixoraBackTrap) {
            armHistoryBackTrap();
        }
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') handleContextualAndroidBack();
    });

    /* ======================================================================
       11. SETTINGS, STORAGE QUOTA & FILTERS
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

                if (txtEl) txtEl.textContent = `${usedMB} MB used of ${quotaGB} GB sandbox storage`;
                if (pctEl) pctEl.textContent = `${usedMB} MB`;
                if (barEl) barEl.style.width = `${pct}%`;
                return;
            } catch {}
        }
        if (txtEl) txtEl.textContent = `${allMedia.length} media items indexed`;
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
            timelineContainer?.querySelectorAll('.photo-grid').forEach(g => {
                g.style.gridTemplateColumns = `repeat(${gridColumns}, 1fr)`;
            });
            showToast(`Grid set to ${gridColumns} columns`);
        });
    });

    document.getElementById('btn-factory-reset')?.addEventListener('click', () => {
        if (confirm('Reset all Pixora favorites, custom albums, Trash items, and Vault PIN?')) {
            const currentThemePref = localStorage.getItem('pixora_theme_pref') || 'dark';
            localStorage.clear();
            localStorage.setItem('pixora_theme_pref', currentThemePref);
            indexedDB.deleteDatabase('PixoraPrivateVaultDB');
            indexedDB.deleteDatabase('PixoraLocalDB');
            syncMediaInBackground(true);
            showToast('App data reset complete');
        }
    });

    const filterChips = document.querySelectorAll('#media-type-chips .filter-chip');
    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.getAttribute('data-filter');
            rebuildFilteredTimeline();
        });
    });

    let searchDebounce = null;
    document.getElementById('photos-search-input')?.addEventListener('input', (e) => {
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(() => {
            searchQuery = e.target.value.trim().toLowerCase();
            rebuildFilteredTimeline();
        }, 120);
    });

    async function rescanAll() {
        await syncMediaInBackground(true);
        showToast(`MediaStore synced (${allMedia.length} items)`);
    }

    document.getElementById('btn-clear-cache')?.addEventListener('click', rescanAll);

    window.showToast = function (msg) {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const t = document.createElement('div');
        t.className = 'toast';
        t.textContent = msg;
        container.appendChild(t);
        setTimeout(() => t.remove(), 2200);
    };

    window.PixoraApp = {
        refreshUI: () => {
            allMedia = allMedia.map(m => ({
                ...m,
                name: PixoraStorage.getRenamedTitle(m.uri) || m.name,
                folder: PixoraStorage.getMovedFolder(m.uri) || m.folder
            }));
            rebuildFilteredTimeline();
            updateTrashBadgesUI();
            if (typeof PixoraAlbums !== 'undefined' && activeTabId === 'tab-albums') {
                PixoraAlbums.renderAlbums(allMedia);
            }
        },
        addSavedMediaItem: (newItem) => {
            if (!newItem) return;
            allMedia.unshift(newItem);
            rebuildFilteredTimeline();
            if (typeof PixoraAlbums !== 'undefined' && activeTabId === 'tab-albums') {
                PixoraAlbums.renderAlbums(allMedia);
            }
        },
        removeMediaInPlace,
        syncFavoriteInDOM,
        promptDeleteMedia,
        openTrashModal
    };

    bootGalleryInstantly();
});
