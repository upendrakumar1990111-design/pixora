/**
 * PIXORA – Full-Screen Photo Viewer & Video Player (web/js/viewer.js)
 * Phase 4: Zoom, Swipe, Video Player, File Info Inspector & Action Shortcuts
 */

const PixoraViewer = (() => {
    let activeItemsList = [];
    let currentIndex = 0;
    let currentZoom = 1;
    let touchStartX = 0;

    // DOM Elements
    const viewerModal = document.getElementById('fullscreen-viewer-modal');
    const viewerTitle = document.getElementById('viewer-file-name');
    const viewerCounter = document.getElementById('viewer-counter');
    const viewerStage = document.getElementById('viewer-stage');
    const viewerImage = document.getElementById('viewer-image');
    const viewerVideo = document.getElementById('viewer-video');
    const btnClose = document.getElementById('btn-viewer-close');
    const btnPrev = document.getElementById('btn-viewer-prev');
    const btnNext = document.getElementById('btn-viewer-next');

    // Zoom Buttons
    const btnZoomIn = document.getElementById('btn-viewer-zoom-in');
    const btnZoomOut = document.getElementById('btn-viewer-zoom-out');
    const btnZoomReset = document.getElementById('btn-viewer-zoom-reset');

    // Toolbar Actions
    const btnFavorite = document.getElementById('btn-viewer-favorite');
    const btnShare = document.getElementById('btn-viewer-share');
    const btnInfo = document.getElementById('btn-viewer-info');
    const btnDelete = document.getElementById('btn-viewer-delete');
    const btnOpenTools = document.getElementById('btn-viewer-open-tools');

    // Info Sheet Elements
    const infoSheet = document.getElementById('viewer-info-sheet');
    const btnCloseInfo = document.getElementById('btn-close-info');
    const infoName = document.getElementById('info-file-name');
    const infoFolder = document.getElementById('info-folder');
    const infoSize = document.getElementById('info-size');
    const infoDim = document.getElementById('info-dimensions');
    const infoType = document.getElementById('info-type');
    const infoPath = document.getElementById('info-path');

    function openViewer(itemsList, startIndex = 0) {
        if (!itemsList || itemsList.length === 0) return;
        activeItemsList = itemsList;
        currentIndex = Math.max(0, Math.min(startIndex, itemsList.length - 1));
        currentZoom = 1;

        if (viewerModal) {
            viewerModal.classList.remove('hidden');
            renderCurrentItem();
        }
    }

    function closeViewer() {
        if (viewerModal) viewerModal.classList.add('hidden');
        if (infoSheet) infoSheet.classList.add('hidden');
        if (viewerVideo) {
            viewerVideo.pause();
            viewerVideo.removeAttribute('src');
        }
    }

    function renderCurrentItem() {
        const item = activeItemsList[currentIndex];
        if (!item) return;

        currentZoom = 1;
        applyZoom();

        if (viewerTitle) viewerTitle.textContent = item.name;
        if (viewerCounter) viewerCounter.textContent = `${currentIndex + 1} / ${activeItemsList.length}`;

        // Sync Favorite Heart state
        const isFav = PixoraStorage.isFavoriteUri(item.uri);
        if (btnFavorite) {
            btnFavorite.classList.toggle('active', isFav);
            btnFavorite.textContent = isFav ? '♥' : '♡';
        }

        // Show Image or Video player
        if (item.type === 'video') {
            viewerImage.classList.add('hidden');
            viewerVideo.classList.remove('hidden');
            viewerVideo.src = item.fullUrl || item.uri;
        } else {
            viewerVideo.pause();
            viewerVideo.classList.add('hidden');
            viewerImage.classList.remove('hidden');
            viewerImage.src = item.fullUrl || item.uri;
        }

        // Populate Info Sheet
        if (infoName) infoName.textContent = item.name;
        if (infoFolder) infoFolder.textContent = item.folder;
        if (infoSize) infoSize.textContent = PixoraMediaBridge.formatFileSize(item.sizeBytes);
        if (infoDim) infoDim.textContent = `${item.width || 1920} × ${item.height || 1080} px`;
        if (infoType) infoType.textContent = item.mimeType || 'image/jpeg';
        if (infoPath) infoPath.textContent = item.relativePath || item.uri;
    }

    function applyZoom() {
        if (viewerImage) {
            viewerImage.style.transform = `scale(${currentZoom})`;
        }
        if (btnZoomReset) {
            btnZoomReset.textContent = `${Math.round(currentZoom * 100)}%`;
        }
    }

    function showPrev() {
        if (activeItemsList.length <= 1) return;
        currentIndex = (currentIndex - 1 + activeItemsList.length) % activeItemsList.length;
        renderCurrentItem();
    }

    function showNext() {
        if (activeItemsList.length <= 1) return;
        currentIndex = (currentIndex + 1) % activeItemsList.length;
        renderCurrentItem();
    }

    /* ======================================================================
       EVENT LISTENERS
       ====================================================================== */
    function initViewerEvents() {
        if (btnClose) btnClose.addEventListener('click', closeViewer);
        if (btnPrev) btnPrev.addEventListener('click', showPrev);
        if (btnNext) btnNext.addEventListener('click', showNext);

        if (btnZoomIn) {
            btnZoomIn.addEventListener('click', () => {
                currentZoom = Math.min(3.5, +(currentZoom + 0.5).toFixed(1));
                applyZoom();
            });
        }

        if (btnZoomOut) {
            btnZoomOut.addEventListener('click', () => {
                currentZoom = Math.max(0.5, +(currentZoom - 0.5).toFixed(1));
                applyZoom();
            });
        }

        if (btnZoomReset) {
            btnZoomReset.addEventListener('click', () => {
                currentZoom = 1;
                applyZoom();
            });
        }

        // Double tap / double click to toggle 1x / 2x zoom
        if (viewerImage) {
            viewerImage.addEventListener('dblclick', () => {
                currentZoom = currentZoom === 1 ? 2 : 1;
                applyZoom();
            });
        }

        // Swipe Gestures on Mobile
        if (viewerStage) {
            viewerStage.addEventListener('touchstart', (e) => {
                if (e.touches.length === 1) touchStartX = e.touches[0].clientX;
            }, { passive: true });

            viewerStage.addEventListener('touchend', (e) => {
                if (currentZoom > 1) return;
                const diffX = e.changedTouches[0].clientX - touchStartX;
                if (Math.abs(diffX) > 60) {
                    if (diffX < 0) showNext();
                    else showPrev();
                }
            }, { passive: true });
        }

        // Keyboard Arrow Navigation
        document.addEventListener('keydown', (e) => {
            if (!viewerModal || viewerModal.classList.contains('hidden')) return;
            if (e.key === 'Escape') closeViewer();
            if (e.key === 'ArrowLeft') showPrev();
            if (e.key === 'ArrowRight') showNext();
        });

        // Favorite Toggle
        if (btnFavorite) {
            btnFavorite.addEventListener('click', () => {
                const item = activeItemsList[currentIndex];
                if (!item) return;
                const nowFav = PixoraStorage.toggleFavoriteUri(item.uri);
                btnFavorite.classList.toggle('active', nowFav);
                btnFavorite.textContent = nowFav ? '♥' : '♡';
                window.showToast(nowFav ? 'Added to Favorites ♥' : 'Removed from Favorites');
                if (window.PixoraApp && window.PixoraApp.refreshUI) {
                    window.PixoraApp.refreshUI();
                }
            });
        }

        // Share API
        if (btnShare) {
            btnShare.addEventListener('click', async () => {
                const item = activeItemsList[currentIndex];
                if (!item) return;
                if (navigator.share) {
                    try {
                        await navigator.share({ title: item.name, url: item.fullUrl || item.uri });
                        return;
                    } catch {}
                }
                window.showToast(`Link copied for ${item.name}`);
            });
        }

        // Info Drawer Toggle
        if (btnInfo) {
            btnInfo.addEventListener('click', () => {
                infoSheet?.classList.toggle('hidden');
            });
        }
        if (btnCloseInfo) {
            btnCloseInfo.addEventListener('click', () => {
                infoSheet?.classList.add('hidden');
            });
        }

        // Delete confirmation
        if (btnDelete) {
            btnDelete.addEventListener('click', () => {
                const item = activeItemsList[currentIndex];
                if (!item) return;
                if (confirm(`Remove "${item.name}" from view?`)) {
                    activeItemsList.splice(currentIndex, 1);
                    if (activeItemsList.length === 0) {
                        closeViewer();
                    } else {
                        currentIndex = Math.min(currentIndex, activeItemsList.length - 1);
                        renderCurrentItem();
                    }
                    window.showToast('Item removed from viewer list');
                }
            });
        }

        // Open Tools Shortcut
        if (btnOpenTools) {
            btnOpenTools.addEventListener('click', () => {
                closeViewer();
                const toolsTab = document.querySelector('.nav-tab[data-tab="tab-tools"]');
                if (toolsTab) toolsTab.click();
                window.showToast('Select an image tool from the Toolkit');
            });
        }
    }

    initViewerEvents();

    return {
        openViewer,
        closeViewer
    };
})();