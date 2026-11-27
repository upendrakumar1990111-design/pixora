/**
 * PIXORA – Photo Editing Studio & EXIF Metadata Inspector (web/js/photo_studio.js)
 * Phase 7: Resize, Compress, Aspect-Ratio Crop, Rotate, Flip, Watermark, Filters & EXIF Stripper
 */

const PixoraPhotoStudio = (() => {
    // Active Image State
    let sourceImg = null;
    let sourceMeta = {
        name: 'Pixora_Edited.jpg',
        origWidth: 0,
        origHeight: 0,
        sizeBytes: 0,
        mimeType: 'image/jpeg',
        exifData: {}
    };

    // Real-time Edit State
    let editState = {
        rotation: 0,        // 0, 90, 180, 270
        flipH: 1,           // 1 or -1
        flipV: 1,           // 1 or -1
        cropRatio: 'free',  // 'free', '1:1', '4:3', '16:9', '9:16'
        targetWidth: 0,
        targetHeight: 0,
        lockAspect: true,
        brightness: 100,    // 50 to 150 (%)
        contrast: 100,      // 50 to 150 (%)
        saturation: 100,    // 0 to 200 (%)
        presetFilter: 'none', // 'none', 'grayscale', 'sepia', 'vivid', 'warm', 'cool'
        watermarkText: '',
        watermarkPos: 'bottom-right',
        watermarkSize: 28,
        watermarkColor: '#ffffff',
        watermarkOpacity: 80,
        exportFormat: 'image/jpeg',
        exportQuality: 0.85
    };

    let activeSubTab = 'transform';
    let lastOutputBlob = null;

    /* ======================================================================
       1. INJECT SCOPED CSS & FULL-SCREEN PHOTO STUDIO MODAL
       ====================================================================== */
    function injectPhotoStudioUI() {
        if (document.getElementById('pixora-photo-studio-modal')) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-photo-studio-styles';
        styleEl.textContent = `
            .photo-studio-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #0B1020);
                color: var(--text-main, #FFFFFF);
                z-index: 225;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                animation: psFadeIn 0.2s ease;
            }
            @keyframes psFadeIn {
                from { opacity: 0; transform: translateY(10px); }
                to   { opacity: 1; transform: translateY(0); }
            }
            .ps-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 10px 16px;
                background: var(--bg-surface, #151C2E);
                border-bottom: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                gap: 10px;
            }
            .ps-header-left {
                display: flex;
                align-items: center;
                gap: 10px;
            }
            .ps-header-left h3 {
                font-size: 1.02rem;
                font-weight: 800;
            }
            .ps-header-actions {
                display: flex;
                align-items: center;
                gap: 8px;
            }
            .ps-workspace {
                flex: 1;
                display: flex;
                flex-direction: column;
                overflow-y: auto;
                max-width: 960px;
                width: 100%;
                margin: 0 auto;
                padding: 12px 14px 24px 14px;
                gap: 12px;
            }
            /* Live Canvas Stage */
            .ps-canvas-stage {
                background: #070A14;
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 18px;
                min-height: 240px;
                max-height: 42dvh;
                display: flex;
                align-items: center;
                justify-content: center;
                position: relative;
                overflow: hidden;
                padding: 10px;
            }
            #ps-preview-canvas {
                max-width: 100%;
                max-height: 38dvh;
                object-fit: contain;
                border-radius: 8px;
                box-shadow: 0 8px 24px rgba(0,0,0,0.5);
            }
            .ps-live-stats-pill {
                position: absolute;
                bottom: 10px;
                left: 50%;
                transform: translateX(-50%);
                background: rgba(15, 23, 42, 0.88);
                border: 1px solid rgba(255,255,255,0.14);
                color: #FFFFFF;
                padding: 4px 12px;
                border-radius: 999px;
                font-size: 0.72rem;
                font-weight: 700;
                white-space: nowrap;
                backdrop-filter: blur(6px);
            }
            /* Sub-navigation tabs */
            .ps-subtabs {
                display: flex;
                gap: 8px;
                overflow-x: auto;
                padding-bottom: 4px;
                flex-shrink: 0;
            }
            .ps-tab-btn {
                padding: 8px 14px;
                border-radius: 999px;
                font-size: 0.78rem;
                font-weight: 700;
                background: var(--bg-surface, #151C2E);
                color: var(--text-muted, #A6B0C3);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                white-space: nowrap;
            }
            .ps-tab-btn.active {
                background: var(--primary, #7C5CFF);
                color: #FFFFFF;
                border-color: var(--primary, #7C5CFF);
            }
            .ps-panel {
                display: none;
                background: var(--bg-surface, #151C2E);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.08));
                border-radius: 18px;
                padding: 16px;
                flex-direction: column;
                gap: 14px;
            }
            .ps-panel.active {
                display: flex;
            }
            .ps-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 8px;
            }
            .ps-grid-2 {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 10px;
            }
            @media (min-width: 600px) {
                .ps-grid-2 {
                    grid-template-columns: repeat(4, 1fr);
                }
            }
            .ps-field {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .ps-field label {
                font-size: 0.73rem;
                font-weight: 600;
                color: var(--text-muted, #A6B0C3);
                display: flex;
                justify-content: space-between;
            }
            .ps-input, .ps-select {
                background: var(--bg-elevated, #1E2740);
                color: var(--text-main, #FFFFFF);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.1));
                border-radius: 10px;
                padding: 9px 11px;
                font-size: 0.82rem;
                font-family: inherit;
                outline: none;
            }
            .ps-chip-btn {
                padding: 7px 12px;
                border-radius: 10px;
                background: var(--bg-elevated, #1E2740);
                color: var(--text-main, #FFFFFF);
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.1));
                font-size: 0.78rem;
                font-weight: 600;
            }
            .ps-chip-btn.active {
                background: var(--secondary-soft, rgba(32,214,199,0.18));
                color: var(--secondary, #20D6C7);
                border-color: var(--secondary, #20D6C7);
            }
            .ps-slider {
                width: 100%;
                accent-color: var(--primary, #7C5CFF);
                cursor: pointer;
            }
            .ps-exif-table {
                display: flex;
                flex-direction: column;
                gap: 8px;
                background: var(--bg-elevated, #1E2740);
                border-radius: 14px;
                padding: 12px 14px;
            }
            .ps-exif-row {
                display: flex;
                justify-content: space-between;
                font-size: 0.8rem;
                border-bottom: 1px solid rgba(255,255,255,0.05);
                padding-bottom: 6px;
                gap: 12px;
            }
            .ps-exif-row:last-child {
                border-bottom: none;
                padding-bottom: 0;
            }
            .ps-exif-row span {
                color: var(--text-muted, #A6B0C3);
            }
            .ps-exif-row strong {
                text-align: right;
                word-break: break-all;
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-photo-studio-modal';
        modalEl.className = 'photo-studio-modal hidden';
        modalEl.innerHTML = `
            <input type="file" id="ps-input-file" class="hidden" accept="image/*">

            <!-- Header -->
            <header class="ps-header">
                <div class="ps-header-left">
                    <button class="icon-btn" id="btn-close-photo-studio" title="Back">&larr;</button>
                    <div>
                        <h3>Photo Studio & EXIF</h3>
                        <span style="font-size:0.7rem;color:var(--text-muted);" id="ps-file-label">Select a photo to begin</span>
                    </div>
                </div>
                <div class="ps-header-actions">
                    <button class="btn-secondary btn-sm" id="btn-ps-pick-gallery">Gallery</button>
                    <button class="btn-secondary btn-sm" id="btn-ps-pick-device">Device</button>
                    <button class="btn-primary btn-sm" id="btn-ps-save-now">Save Image</button>
                </div>
            </header>

            <!-- Main Scrollable Studio Body -->
            <div class="ps-workspace">

                <!-- Live Preview Canvas Stage -->
                <div class="ps-canvas-stage">
                    <canvas id="ps-preview-canvas"></canvas>
                    <div class="ps-live-stats-pill" id="ps-live-stats-pill">No image loaded</div>
                </div>

                <!-- 5 Studio Sub-Tabs -->
                <nav class="ps-subtabs" id="ps-subtabs-nav">
                    <button class="ps-tab-btn active" data-pstab="transform">1. Crop, Rotate & Resize</button>
                    <button class="ps-tab-btn" data-pstab="filters">2. Filters & Adjust</button>
                    <button class="ps-tab-btn" data-pstab="watermark">3. Watermark</button>
                    <button class="ps-tab-btn" data-pstab="compress">4. Compress & Export</button>
                    <button class="ps-tab-btn" data-pstab="exif">5. EXIF & Metadata</button>
                </nav>

                <!-- ==================== PANEL 1: CROP, ROTATE & RESIZE ==================== -->
                <div class="ps-panel active" id="ps-panel-transform">
                    <div>
                        <label style="font-size:0.75rem;color:var(--text-muted);font-weight:700;display:block;margin-bottom:6px;">Rotate & Flip</label>
                        <div class="ps-row">
                            <button class="ps-chip-btn" id="btn-ps-rot-left">&#8634; Rotate -90°</button>
                            <button class="ps-chip-btn" id="btn-ps-rot-right">&#8635; Rotate +90°</button>
                            <button class="ps-chip-btn" id="btn-ps-flip-h">&#8644; Flip Horizontal</button>
                            <button class="ps-chip-btn" id="btn-ps-flip-v">&#8645; Flip Vertical</button>
                            <button class="ps-chip-btn" id="btn-ps-reset-all">Reset All</button>
                        </div>
                    </div>

                    <div>
                        <label style="font-size:0.75rem;color:var(--text-muted);font-weight:700;display:block;margin-bottom:6px;">Aspect-Ratio Crop</label>
                        <div class="ps-row" id="ps-crop-chips">
                            <button class="ps-chip-btn active" data-crop="free">Original (Full)</button>
                            <button class="ps-chip-btn" data-crop="1:1">1:1 Square</button>
                            <button class="ps-chip-btn" data-crop="4:3">4:3 Standard</button>
                            <button class="ps-chip-btn" data-crop="16:9">16:9 Wide</button>
                            <button class="ps-chip-btn" data-crop="9:16">9:16 Story</button>
                        </div>
                    </div>

                    <div>
                        <label style="font-size:0.75rem;color:var(--text-muted);font-weight:700;display:block;margin-bottom:6px;">Resize Dimensions (Pixels & Quick Scale)</label>
                        <div class="ps-grid-2">
                            <div class="ps-field">
                                <label>Width (px)</label>
                                <input type="number" id="ps-input-width" class="ps-input" min="16" max="8000">
                            </div>
                            <div class="ps-field">
                                <label>Height (px)</label>
                                <input type="number" id="ps-input-height" class="ps-input" min="16" max="8000">
                            </div>
                            <div class="ps-field" style="grid-column: span 2;">
                                <label>Quick Percentage Scale</label>
                                <div class="ps-row">
                                    <button class="ps-chip-btn" data-scale="1">100%</button>
                                    <button class="ps-chip-btn" data-scale="0.75">75%</button>
                                    <button class="ps-chip-btn" data-scale="0.5">50%</button>
                                    <button class="ps-chip-btn" data-scale="0.25">25%</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- ==================== PANEL 2: FILTERS & COLOR ADJUSTMENTS ==================== -->
                <div class="ps-panel" id="ps-panel-filters">
                    <div>
                        <label style="font-size:0.75rem;color:var(--text-muted);font-weight:700;display:block;margin-bottom:6px;">1-Tap Color Presets</label>
                        <div class="ps-row" id="ps-filter-presets">
                            <button class="ps-chip-btn active" data-preset="none">Original</button>
                            <button class="ps-chip-btn" data-preset="vivid">Vivid Boost</button>
                            <button class="ps-chip-btn" data-preset="grayscale">B&W Mono</button>
                            <button class="ps-chip-btn" data-preset="sepia">Vintage Sepia</button>
                            <button class="ps-chip-btn" data-preset="warm">Warm Golden</button>
                            <button class="ps-chip-btn" data-preset="cool">Cool Cinema</button>
                        </div>
                    </div>

                    <div class="ps-field">
                        <label><span>Brightness</span><strong id="lbl-ps-brightness">100%</strong></label>
                        <input type="range" id="ps-slider-brightness" class="ps-slider" min="40" max="160" value="100">
                    </div>

                    <div class="ps-field">
                        <label><span>Contrast</span><strong id="lbl-ps-contrast">100%</strong></label>
                        <input type="range" id="ps-slider-contrast" class="ps-slider" min="40" max="160" value="100">
                    </div>

                    <div class="ps-field">
                        <label><span>Saturation</span><strong id="lbl-ps-saturation">100%</strong></label>
                        <input type="range" id="ps-slider-saturation" class="ps-slider" min="0" max="200" value="100">
                    </div>
                </div>

                <!-- ==================== PANEL 3: WATERMARK ==================== -->
                <div class="ps-panel" id="ps-panel-watermark">
                    <div class="ps-grid-2">
                        <div class="ps-field" style="grid-column: span 2;">
                            <label>Watermark Text (Leave empty for none)</label>
                            <input type="text" id="ps-wm-text" class="ps-input" placeholder="e.g. © Shot on PIXORA / Confidential">
                        </div>
                        <div class="ps-field">
                            <label>Position</label>
                            <select id="ps-wm-pos" class="ps-select">
                                <option value="bottom-right">Bottom Right</option>
                                <option value="bottom-left">Bottom Left</option>
                                <option value="center">Center Stamp</option>
                                <option value="top-right">Top Right</option>
                            </select>
                        </div>
                        <div class="ps-field">
                            <label>Text Color</label>
                            <input type="color" id="ps-wm-color" class="ps-input" value="#ffffff" style="height:38px;padding:4px;">
                        </div>
                    </div>

                    <div class="ps-field">
                        <label><span>Font Size</span><strong id="lbl-ps-wm-size">28 px</strong></label>
                        <input type="range" id="ps-wm-size" class="ps-slider" min="14" max="96" value="28">
                    </div>

                    <div class="ps-field">
                        <label><span>Watermark Opacity</span><strong id="lbl-ps-wm-opacity">80%</strong></label>
                        <input type="range" id="ps-wm-opacity" class="ps-slider" min="15" max="100" value="80">
                    </div>
                </div>

                <!-- ==================== PANEL 4: COMPRESS & EXPORT ==================== -->
                <div class="ps-panel" id="ps-panel-compress">
                    <div class="ps-grid-2">
                        <div class="ps-field" style="grid-column: span 2;">
                            <label>Export Image Format</label>
                            <select id="ps-export-format" class="ps-select">
                                <option value="image/jpeg">JPG (Best for Photos & Compression)</option>
                                <option value="image/webp">WEBP (Modern High-Efficiency)</option>
                                <option value="image/png">PNG (Lossless Quality)</option>
                            </select>
                        </div>
                        <div class="ps-field" style="grid-column: span 2;">
                            <label><span>Compression Quality</span><strong id="lbl-ps-quality">85%</strong></label>
                            <input type="range" id="ps-slider-quality" class="ps-slider" min="10" max="100" value="85">
                        </div>
                    </div>

                    <div class="ps-exif-table">
                        <div class="ps-exif-row">
                            <span>Original File Size</span>
                            <strong id="ps-comp-orig-size">-</strong>
                        </div>
                        <div class="ps-exif-row">
                            <span>Estimated Output Size</span>
                            <strong id="ps-comp-new-size" style="color:var(--secondary);">-</strong>
                        </div>
                        <div class="ps-exif-row">
                            <span>Output Dimensions</span>
                            <strong id="ps-comp-dims">-</strong>
                        </div>
                    </div>

                    <button class="btn-primary" id="btn-ps-download-compressed" style="justify-content:center;">
                        Download Compressed / Edited Image
                    </button>
                </div>

                <!-- ==================== PANEL 5: EXIF & METADATA INSPECTOR ==================== -->
                <div class="ps-panel" id="ps-panel-exif">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.95rem;">Image Specifications & EXIF Metadata</h4>
                            <p style="font-size:0.75rem;color:var(--text-muted);">Inspect dimensions, megapixels, camera EXIF tags, or strip metadata for privacy.</p>
                        </div>
                        <button class="btn-primary btn-sm" id="btn-ps-strip-exif">Strip Metadata & Save Clean Copy</button>
                    </div>

                    <div class="ps-exif-table" id="ps-exif-details-box">
                        <!-- Dynamically populated -->
                    </div>
                </div>

            </div>

            <!-- In-App Pixora Gallery Picker Drawer -->
            <div id="ps-gallery-drawer" class="gallery-drawer-overlay hidden">
                <div class="gallery-drawer-box">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <div>
                            <h4>Select Photo from Pixora Gallery</h4>
                            <span style="font-size:0.75rem;color:var(--text-muted);">Tap any photo to load it into Photo Studio</span>
                        </div>
                        <button class="btn-secondary btn-sm" id="btn-close-ps-drawer">Close</button>
                    </div>
                    <div id="ps-gallery-drawer-grid" class="gallery-drawer-grid"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindPhotoStudioEvents();
    }

    /* ======================================================================
       2. OPEN STUDIO & LOAD IMAGE (From Gallery or Device)
       ====================================================================== */
    async function open(initialTab = 'transform', preselectedMediaItem = null) {
        injectPhotoStudioUI();
        const modal = document.getElementById('pixora-photo-studio-modal');
        if (modal) modal.classList.remove('hidden');
        switchSubTab(initialTab);

        if (preselectedMediaItem) {
            await loadFromUrl(preselectedMediaItem.fullUrl || preselectedMediaItem.thumbUrl, preselectedMediaItem.name, preselectedMediaItem.sizeBytes);
        } else if (!sourceImg) {
            // Auto-load the newest photo from Pixora Gallery so the canvas is never blank!
            if (window.PixoraMediaBridge && window.PixoraMediaBridge.scanDeviceMedia) {
                const list = await window.PixoraMediaBridge.scanDeviceMedia(false);
                const firstImg = list.find(m => m.type === 'image');
                if (firstImg) {
                    await loadFromUrl(firstImg.fullUrl || firstImg.thumbUrl, firstImg.name, firstImg.sizeBytes);
                }
            }
        }
    }

    function close() {
        document.getElementById('pixora-photo-studio-modal')?.classList.add('hidden');
    }

    function switchSubTab(tabId) {
        activeSubTab = tabId;
        document.querySelectorAll('#ps-subtabs-nav .ps-tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-pstab') === tabId);
        });
        document.querySelectorAll('.ps-panel').forEach(panel => {
            panel.classList.toggle('active', panel.id === `ps-panel-${tabId}`);
        });
    }

    async function loadFromUrl(url, fileName = 'Photo.jpg', sizeBytes = 0) {
        try {
            let rawBuffer = null;
            try {
                const res = await fetch(url);
                const blob = await res.blob();
                if (!sizeBytes) sizeBytes = blob.size;
                sourceMeta.mimeType = blob.type || 'image/jpeg';
                rawBuffer = await blob.arrayBuffer();
            } catch {}

            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                sourceImg = img;
                sourceMeta.name = fileName;
                sourceMeta.origWidth = img.naturalWidth || img.width || 1200;
                sourceMeta.origHeight = img.naturalHeight || img.height || 900;
                sourceMeta.sizeBytes = sizeBytes || Math.round(sourceMeta.origWidth * sourceMeta.origHeight * 0.45);
                sourceMeta.exifData = rawBuffer ? parseJpegExif(rawBuffer) : {};

                const labelEl = document.getElementById('ps-file-label');
                if (labelEl) labelEl.textContent = `${fileName} (${sourceMeta.origWidth}×${sourceMeta.origHeight})`;

                resetEditStateToOriginal();
                renderCanvasPreview();
                renderExifMetadataTable();
            };
            img.src = url;
        } catch (err) {
            notify('Could not load photo into studio');
        }
    }

    function resetEditStateToOriginal() {
        editState = {
            rotation: 0,
            flipH: 1,
            flipV: 1,
            cropRatio: 'free',
            targetWidth: sourceMeta.origWidth,
            targetHeight: sourceMeta.origHeight,
            lockAspect: true,
            brightness: 100,
            contrast: 100,
            saturation: 100,
            presetFilter: 'none',
            watermarkText: '',
            watermarkPos: 'bottom-right',
            watermarkSize: 28,
            watermarkColor: '#ffffff',
            watermarkOpacity: 80,
            exportFormat: 'image/jpeg',
            exportQuality: 0.85
        };

        // Sync inputs
        const wInp = document.getElementById('ps-input-width');
        const hInp = document.getElementById('ps-input-height');
        if (wInp) wInp.value = editState.targetWidth;
        if (hInp) hInp.value = editState.targetHeight;

        document.getElementById('ps-slider-brightness').value = 100;
        document.getElementById('ps-slider-contrast').value = 100;
        document.getElementById('ps-slider-saturation').value = 100;
        document.getElementById('lbl-ps-brightness').textContent = '100%';
        document.getElementById('lbl-ps-contrast').textContent = '100%';
        document.getElementById('lbl-ps-saturation').textContent = '100%';
        document.getElementById('ps-wm-text').value = '';

        document.querySelectorAll('#ps-crop-chips .ps-chip-btn').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-crop') === 'free');
        });
        document.querySelectorAll('#ps-filter-presets .ps-chip-btn').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-preset') === 'none');
        });
    }

    /* ======================================================================
       3. REAL-TIME CANVAS RENDERER (Crop, Rotate, Resize, Filters, Watermark)
       ====================================================================== */
    function renderCanvasPreview() {
        if (!sourceImg) return;
        const canvas = document.getElementById('ps-preview-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');

        // 1. Calculate Center Crop Region on Source Image
        const srcW = sourceMeta.origWidth;
        const srcH = sourceMeta.origHeight;
        let cropX = 0, cropY = 0, cropW = srcW, cropH = srcH;

        if (editState.cropRatio !== 'free') {
            const [rw, rh] = editState.cropRatio.split(':').map(Number);
            const desiredRatio = rw / rh;
            const currentRatio = srcW / srcH;

            if (currentRatio > desiredRatio) {
                cropW = Math.round(srcH * desiredRatio);
                cropX = Math.round((srcW - cropW) / 2);
            } else {
                cropH = Math.round(srcW / desiredRatio);
                cropY = Math.round((srcH - cropH) / 2);
            }
        }

        // 2. Determine Output Canvas Dimensions
        let outW = Math.max(16, Number(editState.targetWidth) || cropW);
        let outH = Math.max(16, Number(editState.targetHeight) || cropH);

        if (editState.cropRatio !== 'free') {
            const [rw, rh] = editState.cropRatio.split(':').map(Number);
            outH = Math.round(outW * (rh / rw));
        }

        const isRotated90 = (editState.rotation === 90 || editState.rotation === 270);
        canvas.width = isRotated90 ? outH : outW;
        canvas.height = isRotated90 ? outW : outH;

        // 3. Apply CSS/Canvas Filter String (Brightness, Contrast, Saturation, Presets)
        let filterStr = `brightness(${editState.brightness}%) contrast(${editState.contrast}%) saturate(${editState.saturation}%)`;
        if (editState.presetFilter === 'grayscale') filterStr += ' grayscale(100%)';
        else if (editState.presetFilter === 'sepia') filterStr += ' sepia(85%)';
        else if (editState.presetFilter === 'vivid') filterStr += ' saturate(145%) contrast(112%)';
        else if (editState.presetFilter === 'warm') filterStr += ' sepia(28%) saturate(125%)';
        else if (editState.presetFilter === 'cool') filterStr += ' hue-rotate(14deg) saturate(110%)';

        ctx.save();
        ctx.filter = filterStr;

        // 4. Translate, Rotate & Flip
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((editState.rotation * Math.PI) / 180);
        ctx.scale(editState.flipH, editState.flipV);

        ctx.drawImage(
            sourceImg,
            cropX, cropY, cropW, cropH,
            -outW / 2, -outH / 2, outW, outH
        );
        ctx.restore();

        // 5. Draw Custom Text Watermark if entered
        if (editState.watermarkText && editState.watermarkText.trim().length > 0) {
            ctx.save();
            const wmText = editState.watermarkText.trim();
            const scaledFontPx = Math.max(14, Math.round((editState.watermarkSize / 1000) * Math.max(canvas.width, canvas.height)));
            ctx.font = `bold ${scaledFontPx}px Inter, sans-serif`;
            ctx.globalAlpha = editState.watermarkOpacity / 100;
            ctx.fillStyle = editState.watermarkColor;
            ctx.shadowColor = 'rgba(0,0,0,0.75)';
            ctx.shadowBlur = 6;
            ctx.shadowOffsetX = 1;
            ctx.shadowOffsetY = 1;

            const metrics = ctx.measureText(wmText);
            const pad = Math.max(16, Math.round(scaledFontPx * 0.8));
            let tx = pad;
            let ty = canvas.height - pad;

            if (editState.watermarkPos === 'bottom-right') {
                tx = canvas.width - metrics.width - pad;
                ty = canvas.height - pad;
            } else if (editState.watermarkPos === 'bottom-left') {
                tx = pad;
                ty = canvas.height - pad;
            } else if (editState.watermarkPos === 'top-right') {
                tx = canvas.width - metrics.width - pad;
                ty = pad + scaledFontPx;
            } else if (editState.watermarkPos === 'center') {
                tx = (canvas.width - metrics.width) / 2;
                ty = canvas.height / 2;
            }

            ctx.fillText(wmText, tx, ty);
            ctx.restore();
        }

        // 6. Compute Real-Time Output File Size & Update Status Pill
        canvas.toBlob((blob) => {
            if (!blob) return;
            lastOutputBlob = blob;
            const origStr = formatBytes(sourceMeta.sizeBytes);
            const newStr = formatBytes(blob.size);
            const diffPct = sourceMeta.sizeBytes > 0
                ? Math.round((1 - blob.size / sourceMeta.sizeBytes) * 100)
                : 0;
            const savingsTag = diffPct > 0 ? ` (-${diffPct}%)` : '';

            const pill = document.getElementById('ps-live-stats-pill');
            if (pill) {
                pill.textContent = `${canvas.width}×${canvas.height} px • Orig: ${origStr} → New: ${newStr}${savingsTag}`;
            }

            const compOrig = document.getElementById('ps-comp-orig-size');
            const compNew = document.getElementById('ps-comp-new-size');
            const compDims = document.getElementById('ps-comp-dims');
            if (compOrig) compOrig.textContent = `${origStr} (${sourceMeta.origWidth}×${sourceMeta.origHeight})`;
            if (compNew) compNew.textContent = `${newStr}${savingsTag}`;
            if (compDims) compDims.textContent = `${canvas.width} × ${canvas.height} px`;
        }, editState.exportFormat, editState.exportQuality);
    }

    /* ======================================================================
       4. BINARY JPEG EXIF METADATA PARSER & PRIVACY STRIPPER
       ====================================================================== */
    function parseJpegExif(arrayBuffer) {
        const result = {
            hasExifHeader: false,
            cameraMake: 'Not embedded',
            cameraModel: 'Not embedded',
            software: 'Standard encoder',
            dateTime: 'Not embedded',
            gpsDetected: 'No GPS coordinates found'
        };

        try {
            const view = new DataView(arrayBuffer);
            if (view.byteLength < 12 || view.getUint16(0) !== 0xFFD8) {
                return result;
            }

            let offset = 2;
            while (offset + 4 < view.byteLength) {
                const marker = view.getUint16(offset);
                offset += 2;
                if (marker === 0xFFE1) { // APP1 EXIF Marker
                    const segLength = view.getUint16(offset);
                    result.hasExifHeader = true;

                    // Extract printable ASCII strings inside EXIF segment for Make/Model/Date/GPS
                    const segBytes = new Uint8Array(arrayBuffer, offset + 2, Math.min(segLength - 2, view.byteLength - (offset + 2)));
                    const ascii = Array.from(segBytes)
                        .map(b => (b >= 32 && b <= 126) ? String.fromCharCode(b) : '|')
                        .join('');

                    if (ascii.includes('GPS')) {
                        result.gpsDetected = 'GPS Location Segment Present';
                    }

                    const dateMatch = ascii.match(/20\d{2}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/);
                    if (dateMatch) result.dateTime = dateMatch[0];

                    const brands = ['Samsung', 'Xiaomi', 'Redmi', 'OnePlus', 'Google', 'Apple', 'OPPO', 'vivo', 'Realme', 'Motorola', 'Canon', 'Nikon', 'Sony'];
                    for (const brand of brands) {
                        if (ascii.toLowerCase().includes(brand.toLowerCase())) {
                            result.cameraMake = brand;
                            break;
                        }
                    }
                    break;
                } else if ((marker & 0xFF00) !== 0xFF00) {
                    break;
                } else {
                    const len = view.getUint16(offset);
                    offset += len;
                }
            }
        } catch {}

        return result;
    }

    function renderExifMetadataTable() {
        const box = document.getElementById('ps-exif-details-box');
        if (!box) return;

        const w = sourceMeta.origWidth;
        const h = sourceMeta.origHeight;
        const mp = ((w * h) / 1000000).toFixed(2);
        const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
        const div = gcd(w, h) || 1;
        const ex = sourceMeta.exifData || {};

        box.innerHTML = `
            <div class="ps-exif-row"><span>File Name</span><strong>${sourceMeta.name}</strong></div>
            <div class="ps-exif-row"><span>Dimensions</span><strong>${w} × ${h} px (${mp} MP)</strong></div>
            <div class="ps-exif-row"><span>Aspect Ratio</span><strong>${Math.round(w/div)}:${Math.round(h/div)}</strong></div>
            <div class="ps-exif-row"><span>Original File Size</span><strong>${formatBytes(sourceMeta.sizeBytes)}</strong></div>
            <div class="ps-exif-row"><span>MIME Format</span><strong>${sourceMeta.mimeType.toUpperCase()}</strong></div>
            <div class="ps-exif-row"><span>EXIF APP1 Header</span><strong>${ex.hasExifHeader ? 'Present in File' : 'Clean (No EXIF Header)'}</strong></div>
            <div class="ps-exif-row"><span>Camera / Brand</span><strong>${ex.cameraMake || 'Not embedded'}</strong></div>
            <div class="ps-exif-row"><span>Capture Timestamp</span><strong>${ex.dateTime || 'Not embedded'}</strong></div>
            <div class="ps-exif-row"><span>GPS Location Tag</span><strong>${ex.gpsDetected || 'None'}</strong></div>
        `;
    }

    /* ======================================================================
       5. GALLERY PICKER DRAWER & EXPORT DOWNLOAD
       ====================================================================== */
    async function openGalleryPicker() {
        const drawer = document.getElementById('ps-gallery-drawer');
        const grid = document.getElementById('ps-gallery-drawer-grid');
        if (!drawer || !grid) return;

        drawer.classList.remove('hidden');
        grid.innerHTML = '<p style="grid-column:1/-1;">Loading gallery photos...</p>';

        let items = [];
        if (window.PixoraMediaBridge && window.PixoraMediaBridge.scanDeviceMedia) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            items = all.filter(m => m.type === 'image');
        }

        if (items.length === 0) {
            grid.innerHTML = '<p style="grid-column:1/-1;">No photos found. Tap "Device" button in top bar to pick a file.</p>';
            return;
        }

        grid.innerHTML = '';
        items.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `
                <img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">
                <span class="tile-folder-tag">${item.name.slice(0, 14)}</span>
            `;
            tile.addEventListener('click', () => {
                drawer.classList.add('hidden');
                loadFromUrl(item.fullUrl || item.thumbUrl, item.name, item.sizeBytes);
                notify(`Loaded ${item.name}`);
            });
            grid.appendChild(tile);
        });
    }

    function exportAndDownload(customSuffix = 'Edited') {
        if (!lastOutputBlob) {
            notify('Please load an image first');
            return;
        }
        const extMap = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
        const ext = extMap[editState.exportFormat] || 'jpg';
        const baseName = sourceMeta.name.replace(/\.[^/.]+$/, '');
        const outFileName = `${baseName}_${customSuffix}.${ext}`;

        const url = URL.createObjectURL(lastOutputBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = outFileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        notify(`Saved ${outFileName} (${formatBytes(lastOutputBlob.size)})!`);
    }

    /* ======================================================================
       6. EVENT BINDINGS
       ====================================================================== */
    function bindPhotoStudioEvents() {
        document.getElementById('btn-close-photo-studio')?.addEventListener('click', close);

        // Sub-tabs
        document.querySelectorAll('#ps-subtabs-nav .ps-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => switchSubTab(btn.getAttribute('data-pstab')));
        });

        // Pick from Gallery or Device
        document.getElementById('btn-ps-pick-gallery')?.addEventListener('click', openGalleryPicker);
        document.getElementById('btn-close-ps-drawer')?.addEventListener('click', () => {
            document.getElementById('ps-gallery-drawer')?.classList.add('hidden');
        });
        document.getElementById('btn-ps-pick-device')?.addEventListener('click', () => {
            const inp = document.getElementById('ps-input-file');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('ps-input-file')?.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const url = URL.createObjectURL(file);
                loadFromUrl(url, file.name, file.size);
            }
        });

        // Save buttons
        document.getElementById('btn-ps-save-now')?.addEventListener('click', () => exportAndDownload('Pixora'));
        document.getElementById('btn-ps-download-compressed')?.addEventListener('click', () => exportAndDownload('Compressed'));
        document.getElementById('btn-ps-strip-exif')?.addEventListener('click', () => {
            exportAndDownload('Clean_NoEXIF');
            notify('EXIF & GPS metadata stripped via clean Canvas re-encoding!');
        });

        // Rotate & Flip
        document.getElementById('btn-ps-rot-left')?.addEventListener('click', () => {
            editState.rotation = (editState.rotation + 270) % 360;
            renderCanvasPreview();
        });
        document.getElementById('btn-ps-rot-right')?.addEventListener('click', () => {
            editState.rotation = (editState.rotation + 90) % 360;
            renderCanvasPreview();
        });
        document.getElementById('btn-ps-flip-h')?.addEventListener('click', () => {
            editState.flipH *= -1;
            renderCanvasPreview();
        });
        document.getElementById('btn-ps-flip-v')?.addEventListener('click', () => {
            editState.flipV *= -1;
            renderCanvasPreview();
        });
        document.getElementById('btn-ps-reset-all')?.addEventListener('click', () => {
            resetEditStateToOriginal();
            renderCanvasPreview();
            notify('Reset all edits to original');
        });

        // Crop ratio chips
        document.querySelectorAll('#ps-crop-chips .ps-chip-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('#ps-crop-chips .ps-chip-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                editState.cropRatio = btn.getAttribute('data-crop');
                renderCanvasPreview();
            });
        });

        // Resize inputs & quick scale
        const wInp = document.getElementById('ps-input-width');
        const hInp = document.getElementById('ps-input-height');

        wInp?.addEventListener('input', () => {
            const val = parseInt(wInp.value, 10);
            if (!isNaN(val) && val >= 16) {
                editState.targetWidth = val;
                if (editState.lockAspect && sourceMeta.origWidth > 0) {
                    editState.targetHeight = Math.round((val * sourceMeta.origHeight) / sourceMeta.origWidth);
                    if (hInp) hInp.value = editState.targetHeight;
                }
                renderCanvasPreview();
            }
        });

        hInp?.addEventListener('input', () => {
            const val = parseInt(hInp.value, 10);
            if (!isNaN(val) && val >= 16) {
                editState.targetHeight = val;
                if (editState.lockAspect && sourceMeta.origHeight > 0) {
                    editState.targetWidth = Math.round((val * sourceMeta.origWidth) / sourceMeta.origHeight);
                    if (wInp) wInp.value = editState.targetWidth;
                }
                renderCanvasPreview();
            }
        });

        document.querySelectorAll('[data-scale]').forEach(btn => {
            btn.addEventListener('click', () => {
                const factor = parseFloat(btn.getAttribute('data-scale'));
                editState.targetWidth = Math.max(16, Math.round(sourceMeta.origWidth * factor));
                editState.targetHeight = Math.max(16, Math.round(sourceMeta.origHeight * factor));
                if (wInp) wInp.value = editState.targetWidth;
                if (hInp) hInp.value = editState.targetHeight;
                renderCanvasPreview();
            });
        });

        // Filters & Sliders
        document.querySelectorAll('#ps-filter-presets .ps-chip-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('#ps-filter-presets .ps-chip-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                editState.presetFilter = btn.getAttribute('data-preset');
                renderCanvasPreview();
            });
        });

        const bindSlider = (sliderId, labelId, stateKey, unit = '%') => {
            const sl = document.getElementById(sliderId);
            const lb = document.getElementById(labelId);
            sl?.addEventListener('input', () => {
                editState[stateKey] = Number(sl.value);
                if (lb) lb.textContent = `${sl.value}${unit}`;
                renderCanvasPreview();
            });
        };

        bindSlider('ps-slider-brightness', 'lbl-ps-brightness', 'brightness', '%');
        bindSlider('ps-slider-contrast', 'lbl-ps-contrast', 'contrast', '%');
        bindSlider('ps-slider-saturation', 'lbl-ps-saturation', 'saturation', '%');
        bindSlider('ps-wm-size', 'lbl-ps-wm-size', 'watermarkSize', ' px');
        bindSlider('ps-wm-opacity', 'lbl-ps-wm-opacity', 'watermarkOpacity', '%');

        // Watermark Text, Position & Color
        document.getElementById('ps-wm-text')?.addEventListener('input', (e) => {
            editState.watermarkText = e.target.value;
            renderCanvasPreview();
        });
        document.getElementById('ps-wm-pos')?.addEventListener('change', (e) => {
            editState.watermarkPos = e.target.value;
            renderCanvasPreview();
        });
        document.getElementById('ps-wm-color')?.addEventListener('input', (e) => {
            editState.watermarkColor = e.target.value;
            renderCanvasPreview();
        });

        // Compression & Format
        document.getElementById('ps-export-format')?.addEventListener('change', (e) => {
            editState.exportFormat = e.target.value;
            renderCanvasPreview();
        });
        document.getElementById('ps-slider-quality')?.addEventListener('input', (e) => {
            const val = Number(e.target.value);
            editState.exportQuality = val / 100;
            const lb = document.getElementById('lbl-ps-quality');
            if (lb) lb.textContent = `${val}%`;
            renderCanvasPreview();
        });
    }

    function formatBytes(bytes) {
        if (!bytes) return '0 KB';
        const kb = bytes / 1024;
        if (kb < 1024) return `${kb.toFixed(1)} KB`;
        return `${(kb / 1024).toFixed(2)} MB`;
    }

    function notify(msg) {
        if (window.showToast) window.showToast(msg);
    }

    // Automatically hook into Tools tab cards (`photo-editor`, `exif-inspector`, `compress-image`, `resize-image`)
    document.addEventListener('DOMContentLoaded', () => {
        injectPhotoStudioUI();

        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="photo-editor"], [data-tool="image-studio"], [data-tool="exif-inspector"], [data-tool="compress-image"], [data-tool="resize-image"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                const toolType = trigger.getAttribute('data-tool');
                if (toolType === 'exif-inspector') open('exif');
                else if (toolType === 'compress-image') open('compress');
                else open('transform');
            }
        }, true);
    });

    return {
        open,
        close
    };
})();
window.PixoraPhotoStudio = PixoraPhotoStudio;
