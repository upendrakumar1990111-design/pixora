/**
 * PIXORA v4.1 – 4D Glass Fullscreen Photo & Video Viewer (web/js/viewer.js)
 * Fixed: Global window.PixoraViewer binding, 2-Finger Pinch-to-Zoom, 1-Finger Pan/Drag,
 * Double-Tap Zoom, Mouse-Wheel Zoom, Quick Rotate, Edit, Info Drawer, Vault & Persistent Delete
 */

const PixoraViewer = (() => {
    const DELETED_URIS_KEY = 'pixora_deleted_media_uris';

    let activeItemsList = [];
    let currentIndex = 0;

    // Transform State (Zoom, Pan & Quick Rotate)
    let currentZoom = 1;
    let panX = 0;
    let panY = 0;
    let quickRotation = 0;

    // Touch & Gesture Tracking
    let isPanning = false;
    let startPanX = 0;
    let startPanY = 0;
    let touchStartX = 0;
    let touchStartY = 0;
    let initialPinchDist = null;
    let pinchStartZoom = 1;
    let lastTapTime = 0;

    /* ======================================================================
       1. ENSURE UPGRADED VIEWER MODAL & TOUCH CSS EXIST
       ====================================================================== */
    function ensureViewerDOM() {
        if (!document.getElementById('pixora-viewer-fix-styles')) {
            const st = document.createElement('style');
            st.id = 'pixora-viewer-fix-styles';
            st.textContent = `
                #fullscreen-viewer-modal {
                    position: fixed;
                    inset: 0;
                    background: var(--bg-glass-heavy, rgba(8, 11, 20, 0.94));
                    backdrop-filter: blur(28px) saturate(190%);
                    -webkit-backdrop-filter: blur(28px) saturate(190%);
                    z-index: 260;
                    display: flex;
                    flex-direction: column;
                    justify-content: space-between;
                    user-select: none;
                    overflow: hidden;
                }
                #viewer-stage {
                    flex: 1;
                    position: relative;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    overflow: hidden;
                    touch-action: none;
                    cursor: grab;
                }
                #viewer-stage:active {
                    cursor: grabbing;
                }
                #viewer-image {
                    max-width: 96%;
                    max-height: 72dvh;
                    object-fit: contain;
                    border-radius: 12px;
                    transform-origin: center center;
                    will-change: transform;
                    touch-action: none;
                    pointer-events: auto;
                }
                .viewer-floating-zoom-pill {
                    position: absolute;
                    bottom: 14px;
                    left: 50%;
                    transform: translateX(-50%);
                    background: rgba(15, 23, 42, 0.78);
                    backdrop-filter: blur(12px);
                    border: 1px solid rgba(255, 255, 255, 0.2);
                    border-radius: 999px;
                    padding: 4px 10px;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    z-index: 15;
                    color: #FFFFFF;
                    font-size: 0.75rem;
                    font-weight: 700;
                }
                .viewer-floating-zoom-pill button {
                    width: 26px;
                    height: 26px;
                    border-radius: 50%;
                    background: rgba(255, 255, 255, 0.14);
                    color: #FFFFFF;
                    font-size: 0.95rem;
                    font-weight: 800;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                .viewer-bottom-dock {
                    display: flex;
                    align-items: center;
                    justify-content: space-around;
                    gap: 6px;
                    margin: 0 12px max(12px, env(safe-area-inset-bottom)) 12px;
                    padding: 10px 12px;
                    border-radius: 22px;
                    overflow-x: auto;
                }
                .viewer-dock-btn {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 4px;
                    padding: 8px 12px;
                    border-radius: 14px;
                    background: var(--bg-elevated, rgba(255,255,255,0.08));
                    border: 1px solid var(--border-subtle, rgba(255,255,255,0.14));
                    color: var(--text-main, #FFFFFF);
                    font-size: 0.72rem;
                    font-weight: 700;
                    min-width: 58px;
                    flex-shrink: 0;
                }
                .viewer-dock-btn span.dock-ico {
                    font-size: 1.05rem;
                    line-height: 1;
                }
                .viewer-dock-btn.danger {
                    background: rgba(236, 72, 153, 0.18);
                    border-color: rgba(236, 72, 153, 0.45);
                    color: #F472B6;
                }
            `;
            document.head.appendChild(st);
        }

        let modal = document.getElementById('fullscreen-viewer-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'fullscreen-viewer-modal';
            modal.className = 'viewer-modal hidden';
            document.body.appendChild(modal);
        }

        // Upgrade modal structure with full controls
        if (!modal.getAttribute('data-upgraded-v41')) {
            modal.setAttribute('data-upgraded-v41', 'true');
            modal.innerHTML = `
                <header class="viewer-topbar glass-panel-4d">
                    <button class="viewer-icon-btn bouncy-press" id="btn-viewer-close" title="Back">&larr;</button>
                    <div class="viewer-title-box">
                        <h4 id="viewer-file-name">photo.jpg</h4>
                        <span id="viewer-counter">1 / 1</span>
                    </div>
                    <div class="viewer-top-actions">
                        <button class="viewer-icon-btn bouncy-press" id="btn-viewer-favorite" title="Favorite">♥</button>
                        <button class="viewer-icon-btn bouncy-press" id="btn-viewer-rotate" title="Rotate 90°">&#8635;</button>
                        <button class="viewer-icon-btn bouncy-press" id="btn-viewer-download" title="Download / Save">&#8681;</button>
                    </div>
                </header>

                <div class="viewer-stage" id="viewer-stage">
                    <button class="viewer-arrow left bouncy-press" id="btn-viewer-prev" title="Previous">&lsaquo;</button>
                    <div class="viewer-media-wrapper" id="viewer-media-wrapper">
                        <img id="viewer-image" src="" alt="Fullscreen View" draggable="false">
                        <video id="viewer-video" class="hidden" controls playsinline></video>
                    </div>
                    <button class="viewer-arrow right bouncy-press" id="btn-viewer-next" title="Next">&rsaquo;</button>

                    <!-- Floating Zoom Indicator Pill -->
                    <div class="viewer-floating-zoom-pill">
                        <button id="btn-viewer-zoom-out" title="Zoom Out">&minus;</button>
                        <span id="btn-viewer-zoom-reset" style="cursor:pointer;min-width:44px;text-align:center;" title="Tap to Reset Zoom">100%</span>
                        <button id="btn-viewer-zoom-in" title="Zoom In">&#43;</button>
                    </div>
                </div>

                <!-- Slide-Up File Info Drawer -->
                <div id="viewer-info-sheet" class="viewer-info-sheet glass-panel-4d hidden">
                    <div class="info-header">
                        <h4>Photo Details & Info</h4>
                        <button class="viewer-icon-btn bouncy-press" id="btn-close-info" style="width:30px;height:30px;">&times;</button>
                    </div>
                    <div class="info-grid">
                        <div class="info-row"><span>File Name</span><strong id="info-file-name">-</strong></div>
                        <div class="info-row"><span>Album / Folder</span><strong id="info-folder">-</strong></div>
                        <div class="info-row"><span>Resolution</span><strong id="info-dimensions">-</strong></div>
                        <div class="info-row"><span>File Size</span><strong id="info-size">-</strong></div>
                        <div class="info-row"><span>Format</span><strong id="info-type">-</strong></div>
                        <div class="info-row"><span>Location Path</span><strong id="info-path">-</strong></div>
                    </div>
                </div>

                <!-- Bottom Action Dock: Edit, Info, Convert, Vault, Share, Delete -->
                <footer class="viewer-bottom-dock glass-panel-4d">
                    <button class="viewer-dock-btn bouncy-press" id="btn-viewer-open-tools">
                        <span class="dock-ico">✏️</span>
                        <span>Edit</span>
                    </button>
                    <button class="viewer-dock-btn bouncy-press" id="btn-viewer-info">
                        <span class="dock-ico">ℹ️</span>
                        <span>Info</span>
                    </button>
                    <button class="viewer-dock-btn bouncy-press" id="btn-viewer-convert">
                        <span class="dock-ico">🔄</span>
                        <span>Convert</span>
                    </button>
                    <button class="viewer-dock-btn bouncy-press" id="btn-viewer-vault">
                        <span class="dock-ico">🔒</span>
                        <span>Vault</span>
                    </button>
                    <button class="viewer-dock-btn bouncy-press" id="btn-viewer-share">
                        <span class="dock-ico">⤴️</span>
                        <span>Share</span>
                    </button>
                    <button class="viewer-dock-btn danger bouncy-press" id="btn-viewer-delete">
                        <span class="dock-ico">🗑️</span>
                        <span>Delete</span>
                    </button>
                </footer>
            `;
            bindViewerEvents();
        }
    }

    /* ======================================================================
       2. OPEN / CLOSE & RENDER CURRENT PHOTO OR VIDEO
       ====================================================================== */
    function openViewer(itemsList, startIndex = 0) {
        ensureViewerDOM();
        if (!itemsList || itemsList.length === 0) return;

        activeItemsList = itemsList;
        currentIndex = Math.max(0, Math.min(startIndex, itemsList.length - 1));

        const modal = document.getElementById('fullscreen-viewer-modal');
        if (modal) {
            modal.classList.remove('hidden');
            renderCurrentItem();
        }
    }

    function closeViewer() {
        const modal = document.getElementById('fullscreen-viewer-modal');
        const infoSheet = document.getElementById('viewer-info-sheet');
        const video = document.getElementById('viewer-video');

        if (modal) modal.classList.add('hidden');
        if (infoSheet) infoSheet.classList.add('hidden');
        if (video) {
            video.pause();
            video.removeAttribute('src');
        }
    }

    function isOpen() {
        const modal = document.getElementById('fullscreen-viewer-modal');
        return Boolean(modal && !modal.classList.contains('hidden'));
    }

    function isInfoSheetOpen() {
        const infoSheet = document.getElementById('viewer-info-sheet');
        return Boolean(infoSheet && !infoSheet.classList.contains('hidden'));
    }

    function closeInfoSheet() {
        document.getElementById('viewer-info-sheet')?.classList.add('hidden');
    }

    function getCurrentItem() {
        return activeItemsList[currentIndex] || null;
    }

    function resetTransform() {
        currentZoom = 1;
        panX = 0;
        panY = 0;
        quickRotation = 0;
        applyTransform(true);
    }

    function applyTransform(animate = false) {
        const img = document.getElementById('viewer-image');
        const zoomResetLbl = document.getElementById('btn-viewer-zoom-reset');

        if (currentZoom <= 1) {
            currentZoom = 1;
            panX = 0;
            panY = 0;
        }

        if (img) {
            img.style.transition = animate ? 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
            img.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${currentZoom}) rotate(${quickRotation}deg)`;
        }
        if (zoomResetLbl) {
            zoomResetLbl.textContent = `${Math.round(currentZoom * 100)}%`;
        }
    }

    function renderCurrentItem() {
        const item = getCurrentItem();
        if (!item) return;

        resetTransform();

        const titleEl = document.getElementById('viewer-file-name');
        const countEl = document.getElementById('viewer-counter');
        const favBtn = document.getElementById('btn-viewer-favorite');
        const imgEl = document.getElementById('viewer-image');
        const vidEl = document.getElementById('viewer-video');

        if (titleEl) titleEl.textContent = item.name;
        if (countEl) countEl.textContent = `${currentIndex + 1} / ${activeItemsList.length}`;

        const isFav = window.PixoraStorage ? PixoraStorage.isFavoriteUri(item.uri) : false;
        if (favBtn) {
            favBtn.classList.toggle('active', isFav);
            favBtn.textContent = isFav ? '♥' : '♡';
        }

        if (item.type === 'video') {
            imgEl?.classList.add('hidden');
            if (vidEl) {
                vidEl.classList.remove('hidden');
                vidEl.src = item.fullUrl || item.uri;
            }
        } else {
            if (vidEl) {
                vidEl.pause();
                vidEl.classList.add('hidden');
            }
            if (imgEl) {
                imgEl.classList.remove('hidden');
                imgEl.onload = () => {
                    const realW = imgEl.naturalWidth || item.width || 1920;
                    const realH = imgEl.naturalHeight || item.height || 1080;
                    const mp = ((realW * realH) / 1000000).toFixed(1);
                    const dimEl = document.getElementById('info-dimensions');
                    if (dimEl) dimEl.textContent = `${realW} × ${realH} px (${mp} MP)`;
                };
                imgEl.src = item.fullUrl || item.thumbUrl || item.uri;
            }
        }

        // Populate Info Sheet
        const sizeStr = window.PixoraMediaBridge ? PixoraMediaBridge.formatFileSize(item.sizeBytes) : '';
        document.getElementById('info-file-name').textContent = item.name || '-';
        document.getElementById('info-folder').textContent = item.folder || 'Gallery';
        document.getElementById('info-size').textContent = sizeStr;
        document.getElementById('info-dimensions').textContent = `${item.width || 1920} × ${item.height || 1080} px`;
        document.getElementById('info-type').textContent = (item.mimeType || 'image/jpeg').toUpperCase();
        document.getElementById('info-path').textContent = item.relativePath || item.uri;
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
       3. HAND PINCH-TO-ZOOM, FINGER PAN, DOUBLE-TAP & BUTTON EVENTS
       ====================================================================== */
    function bindViewerEvents() {
        const stage = document.getElementById('viewer-stage');
        const img = document.getElementById('viewer-image');

        document.getElementById('btn-viewer-close')?.addEventListener('click', closeViewer);
        document.getElementById('btn-viewer-prev')?.addEventListener('click', showPrev);
        document.getElementById('btn-viewer-next')?.addEventListener('click', showNext);

        // Zoom Buttons
        document.getElementById('btn-viewer-zoom-in')?.addEventListener('click', () => {
            currentZoom = Math.min(5, +(currentZoom + 0.5).toFixed(2));
            applyTransform(true);
        });
        document.getElementById('btn-viewer-zoom-out')?.addEventListener('click', () => {
            currentZoom = Math.max(1, +(currentZoom - 0.5).toFixed(2));
            applyTransform(true);
        });
        document.getElementById('btn-viewer-zoom-reset')?.addEventListener('click', () => {
            resetTransform();
        });

        // Quick 90° Rotate inside Viewer
        document.getElementById('btn-viewer-rotate')?.addEventListener('click', () => {
            quickRotation = (quickRotation + 90) % 360;
            applyTransform(true);
        });

        // Download / Save Copy
        document.getElementById('btn-viewer-download')?.addEventListener('click', () => {
            const item = getCurrentItem();
            if (!item) return;
            const a = document.createElement('a');
            a.href = item.fullUrl || item.uri;
            a.download = item.name || 'Pixora_Media';
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.showToast?.(`Saved ${item.name}`);
        });

        // PC Mouse Wheel Zoom
        stage?.addEventListener('wheel', (e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.35 : -0.35;
            currentZoom = Math.min(5, Math.max(1, +(currentZoom + delta).toFixed(2)));
            applyTransform(false);
        }, { passive: false });

        // PC Mouse Drag to Pan when Zoomed In
        stage?.addEventListener('mousedown', (e) => {
            if (currentZoom <= 1 || e.target.closest('button')) return;
            isPanning = true;
            startPanX = e.clientX - panX;
            startPanY = e.clientY - panY;
        });
        window.addEventListener('mousemove', (e) => {
            if (!isPanning) return;
            panX = e.clientX - startPanX;
            panY = e.clientY - startPanY;
            applyTransform(false);
        });
        window.addEventListener('mouseup', () => {
            isPanning = false;
        });

        // Double-Click (PC) Zoom Toggle
        img?.addEventListener('dblclick', (e) => {
            e.preventDefault();
            if (currentZoom > 1) {
                resetTransform();
            } else {
                currentZoom = 2.5;
                applyTransform(true);
            }
        });

        // Touch Start: 2-Finger Pinch OR 1-Finger Pan / Swipe
        stage?.addEventListener('touchstart', (e) => {
            if (e.target.closest('button')) return;

            if (e.touches.length === 2) {
                isPanning = false;
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                initialPinchDist = Math.hypot(dx, dy);
                pinchStartZoom = currentZoom;
            } else if (e.touches.length === 1) {
                touchStartX = e.touches[0].clientX;
                touchStartY = e.touches[0].clientY;
                if (currentZoom > 1) {
                    isPanning = true;
                    startPanX = e.touches[0].clientX - panX;
                    startPanY = e.touches[0].clientY - panY;
                }
            }
        }, { passive: true });

        // Touch Move: Smooth Pinch Zoom OR Finger Drag Pan
        stage?.addEventListener('touchmove', (e) => {
            if (e.touches.length === 2 && initialPinchDist) {
                e.preventDefault();
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                const dist = Math.hypot(dx, dy);
                const scaleFactor = dist / initialPinchDist;
                currentZoom = Math.min(5, Math.max(1, +(pinchStartZoom * scaleFactor).toFixed(2)));
                applyTransform(false);
            } else if (e.touches.length === 1 && isPanning && currentZoom > 1) {
                e.preventDefault();
                panX = e.touches[0].clientX - startPanX;
                panY = e.touches[0].clientY - startPanY;
                applyTransform(false);
            }
        }, { passive: false });

        // Touch End: Double-Tap Zoom OR Swipe Next/Prev/Close
        stage?.addEventListener('touchend', (e) => {
            if (e.touches.length < 2) {
                initialPinchDist = null;
            }
            if (e.touches.length === 0) {
                isPanning = false;
            }
            if (e.target.closest('button') || e.changedTouches.length !== 1) return;

            const now = Date.now();
            const endX = e.changedTouches[0].clientX;
            const endY = e.changedTouches[0].clientY;
            const diffX = endX - touchStartX;
            const diffY = endY - touchStartY;

            // Check Double-Tap to Zoom
            if (now - lastTapTime < 280 && Math.abs(diffX) < 25 && Math.abs(diffY) < 25) {
                if (currentZoom > 1) {
                    resetTransform();
                } else {
                    currentZoom = 2.5;
                    applyTransform(true);
                }
                lastTapTime = 0;
                return;
            }
            lastTapTime = now;

            // When at 1x Zoom: Swipe Left/Right changes photo, Swipe Down closes viewer
            if (currentZoom <= 1.05) {
                if (Math.abs(diffX) > 55 && Math.abs(diffX) > Math.abs(diffY)) {
                    if (diffX < 0) showNext();
                    else showPrev();
                } else if (diffY > 115 && Math.abs(diffY) > Math.abs(diffX) * 1.5) {
                    closeViewer();
                }
            }
        });

        // Keyboard Arrows
        document.addEventListener('keydown', (e) => {
            if (!isOpen()) return;
            if (e.key === 'ArrowLeft') showPrev();
            if (e.key === 'ArrowRight') showNext();
            if (e.key === '+' || e.key === '=') {
                currentZoom = Math.min(5, currentZoom + 0.5);
                applyTransform(true);
            }
            if (e.key === '-') {
                currentZoom = Math.max(1, currentZoom - 0.5);
                applyTransform(true);
            }
        });

        // 1. EDIT BUTTON -> Opens Photo Studio with current photo
        document.getElementById('btn-viewer-open-tools')?.addEventListener('click', () => {
            const item = getCurrentItem();
            if (!item) return;
            closeViewer();
            if (window.PixoraPhotoStudio) {
                window.PixoraPhotoStudio.open('transform', item);
            } else {
                document.querySelector('[data-tool="photo-editor"]')?.click();
            }
        });

        // 2. INFO BUTTON -> Toggles File Specifications Sheet
        document.getElementById('btn-viewer-info')?.addEventListener('click', () => {
            document.getElementById('viewer-info-sheet')?.classList.toggle('hidden');
        });
        document.getElementById('btn-close-info')?.addEventListener('click', closeInfoSheet);

        // 3. CONVERT BUTTON -> Opens Converter / PDF Studio
        document.getElementById('btn-viewer-convert')?.addEventListener('click', () => {
            const item = getCurrentItem();
            closeViewer();
            const convBtn = document.querySelector('[data-tool="image-converter"]');
            if (convBtn) convBtn.click();
            else if (window.PixoraPhotoStudio && item) window.PixoraPhotoStudio.open('compress', item);
        });

        // 4. VAULT BUTTON -> Opens Private Vault
        document.getElementById('btn-viewer-vault')?.addEventListener('click', () => {
            closeViewer();
            if (window.PixoraPrivateVault) {
                window.PixoraPrivateVault.open();
            } else {
                document.querySelector('[data-tool="private-vault"]')?.click();
            }
        });

        // 5. FAVORITE BUTTON
        document.getElementById('btn-viewer-favorite')?.addEventListener('click', () => {
            const item = getCurrentItem();
            if (!item || !window.PixoraStorage) return;
            const nowFav = PixoraStorage.toggleFavoriteUri(item.uri);
            const favBtn = document.getElementById('btn-viewer-favorite');
            if (favBtn) {
                favBtn.classList.toggle('active', nowFav);
                favBtn.textContent = nowFav ? '♥' : '♡';
            }
            window.showToast?.(nowFav ? 'Added to Favorites ♥' : 'Removed from Favorites');
            window.PixoraApp?.refreshUI?.();
        });

        // 6. SHARE BUTTON
        document.getElementById('btn-viewer-share')?.addEventListener('click', async () => {
            const item = getCurrentItem();
            if (!item) return;
            if (navigator.share) {
                try {
                    await navigator.share({ title: item.name, url: item.fullUrl || item.uri });
                    return;
                } catch {}
            }
            navigator.clipboard?.writeText(item.fullUrl || item.uri);
            window.showToast?.(`Link copied for ${item.name}`);
        });

        // 7. DELETE BUTTON -> Persistent Delete from Gallery
        document.getElementById('btn-viewer-delete')?.addEventListener('click', () => {
            const item = getCurrentItem();
            if (!item) return;
            if (confirm(`Delete "${item.name}" from Pixora Gallery?`)) {
                saveDeletedUri(item.uri);
                activeItemsList.splice(currentIndex, 1);

                if (window.PixoraApp && window.PixoraApp.removeMediaById) {
                    window.PixoraApp.removeMediaById(item.id);
                }

                if (activeItemsList.length === 0) {
                    closeViewer();
                } else {
                    currentIndex = Math.min(currentIndex, activeItemsList.length - 1);
                    renderCurrentItem();
                }
                window.showToast?.(`Deleted "${item.name}"`);
            }
        });
    }

    function getDeletedUris() {
        try {
            return JSON.parse(localStorage.getItem(DELETED_URIS_KEY) || '[]');
        } catch {
            return [];
        }
    }

    function saveDeletedUri(uri) {
        const list = getDeletedUris();
        if (!list.includes(uri)) {
            list.push(uri);
            localStorage.setItem(DELETED_URIS_KEY, JSON.stringify(list));
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        ensureViewerDOM();
    });

    const api = {
        openViewer,
        closeViewer,
        isOpen,
        isInfoSheetOpen,
        closeInfoSheet,
        getDeletedUris
    };

    // Attach globally to window so app.js and albums.js always find it
    window.PixoraViewer = api;
    return api;
})();
