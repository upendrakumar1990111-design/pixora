/**
 * PIXORA v5.2 – Mobile-First Liquid Glass Photo Editor (web/js/photo_studio.js)
 * - Compact mobile header with all top actions unified inside a 3-dot (⋮) menu
 * - Large, sharp high-DPI canvas preview fitting available mobile screen space
 * - Zero-scroll bottom control dock (Crop/Rotate, Filters/Adjust, Resize/Compress, EXIF)
 * - Save & Exit directly into "Pictures/PIXORA Edited" without overwriting originals
 */

const PixoraPhotoStudio = (() => {
    let sourceImage = new Image();
    let currentMediaItem = null;
    let isImageLoaded = false;
    let isDirty = false;
    let activeToolTab = 'transform'; // 'transform' | 'adjust' | 'resize' | 'exif'
    let activeAdjustParam = 'brightness'; // 'brightness' | 'contrast' | 'saturation' | 'warmth'

    const editState = {
        rotation: 0,
        flipH: 1,
        flipV: 1,
        aspectRatio: 'free', // 'free' | '1:1' | '4:3' | '16:9' | '9:16'
        zoomCrop: 100,       // 100% to 200%
        filterPreset: 'normal',
        brightness: 100,
        contrast: 100,
        saturation: 100,
        warmth: 0,
        targetWidth: 0,
        targetHeight: 0,
        lockAspect: true,
        outputFormat: 'image/jpeg',
        quality: 0.92
    };

    const FILTER_PRESETS = [
        { id: 'normal',  label: 'Original', brightness: 100, contrast: 100, saturation: 100, warmth: 0 },
        { id: 'vivid',   label: 'Vivid',    brightness: 104, contrast: 118, saturation: 135, warmth: 6 },
        { id: 'cyber',   label: 'Cyber',    brightness: 102, contrast: 124, saturation: 140, warmth: -18 },
        { id: 'warm',    label: 'Golden',   brightness: 105, contrast: 108, saturation: 118, warmth: 28 },
        { id: 'cool',    label: 'Arctic',   brightness: 103, contrast: 110, saturation: 92,  warmth: -26 },
        { id: 'bw',      label: 'B&W',      brightness: 105, contrast: 128, saturation: 0,   warmth: 0 },
        { id: 'vintage', label: 'Vintage',  brightness: 98,  contrast: 92,  saturation: 75,  warmth: 34 },
        { id: 'noir',    label: 'Noir',     brightness: 92,  contrast: 145, saturation: 0,   warmth: 8 }
    ];

    function injectStudioUI() {
        if (document.getElementById('pixora-photo-studio-modal')) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-photo-studio-styles';
        styleEl.textContent = `
            .ps-modal {
                position: fixed;
                inset: 0;
                height: 100dvh;
                width: 100vw;
                background: var(--bg-main, #070A12);
                color: var(--text-main, #F8FAFC);
                z-index: 245;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                user-select: none;
                animation: psFadeIn 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
            }
            @keyframes psFadeIn {
                from { opacity: 0; transform: scale3d(0.97, 0.97, 1); }
                to   { opacity: 1; transform: scale3d(1, 1, 1); }
            }

            /* Compact Mobile Header (Minimal top spacing) */
            .ps-header {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: space-between;
                height: 46px;
                margin: max(4px, env(safe-area-inset-top)) 6px 2px 6px;
                padding: 0 10px;
                border-radius: 16px;
                flex-shrink: 0;
                z-index: 40;
            }
            .ps-header-left {
                display: flex;
                align-items: center;
                gap: 8px;
                min-width: 0;
            }
            .ps-title-wrap {
                display: flex;
                align-items: center;
                gap: 7px;
                min-width: 0;
            }
            .ps-title-wrap h3 {
                font-size: 0.94rem;
                font-weight: 800;
                white-space: nowrap;
            }
            .ps-res-pill {
                font-size: 0.62rem;
                font-weight: 800;
                padding: 2px 7px;
                border-radius: 999px;
                background: var(--secondary-soft, rgba(34,211,238,0.16));
                color: var(--secondary, #22D3EE);
                border: 1px solid rgba(34,211,238,0.3);
                white-space: nowrap;
            }
            .ps-header-right {
                display: flex;
                align-items: center;
                gap: 6px;
            }
            .ps-icon-btn {
                width: 34px;
                height: 34px;
                border-radius: 11px;
                background: var(--bg-elevated, rgba(255,255,255,0.1));
                border: 1px solid var(--border-subtle, rgba(255,255,255,0.14));
                color: var(--text-main, #FFF);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 1.05rem;
                font-weight: 800;
            }

            /* 3-Dot Header Menu Popover */
            .ps-menu-popover {
                position: absolute;
                top: calc(100% + 6px);
                right: 4px;
                width: 235px;
                border-radius: 18px;
                padding: 6px;
                background: var(--glass-reflection), var(--bg-modal, rgba(15, 21, 38, 0.96));
                backdrop-filter: blur(22px) saturate(190%);
                -webkit-backdrop-filter: blur(22px) saturate(190%);
                border: 1px solid var(--border-subtle);
                border-top: 1px solid var(--border-shine);
                box-shadow: var(--shadow-float);
                z-index: 90;
                transform-origin: top right;
                animation: oppoMenuPop 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
            }

            /* Maximized Sharp Photo Preview Stage */
            .ps-stage {
                flex: 1;
                min-height: 0;
                position: relative;
                margin: 2px 6px;
                border-radius: 18px;
                background: rgba(4, 6, 12, 0.55);
                border: 1px solid var(--border-subtle);
                display: flex;
                align-items: center;
                justify-content: center;
                overflow: hidden;
                padding: 6px;
            }
            [data-theme="light"] .ps-stage {
                background: rgba(226, 232, 240, 0.65);
            }
            .ps-canvas-wrap {
                position: relative;
                width: 100%;
                height: 100%;
                display: flex;
                align-items: center;
                justify-content: center;
            }
            #ps-preview-canvas {
                max-width: 100%;
                max-height: 100%;
                width: auto;
                height: auto;
                object-fit: contain;
                border-radius: 10px;
                box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
                image-rendering: auto;
                transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
            }
            .ps-crop-grid-overlay {
                position: absolute;
                pointer-events: none;
                border: 1.5px solid rgba(34, 211, 238, 0.85);
                border-radius: 8px;
                box-shadow: 0 0 0 1px rgba(0,0,0,0.4), inset 0 0 0 1px rgba(255,255,255,0.25);
                background-image:
                    linear-gradient(to right, rgba(255,255,255,0.22) 1px, transparent 1px),
                    linear-gradient(to bottom, rgba(255,255,255,0.22) 1px, transparent 1px);
                background-size: 33.33% 33.33%;
                opacity: 0;
                transition: opacity 0.2s ease;
            }
            .ps-crop-grid-overlay.active {
                opacity: 1;
            }
            .ps-stage-badge {
                position: absolute;
                bottom: 8px;
                left: 50%;
                transform: translateX(-50%);
                background: rgba(8, 11, 20, 0.72);
                backdrop-filter: blur(10px);
                border: 1px solid rgba(255, 255, 255, 0.18);
                color: #F8FAFC;
                font-size: 0.66rem;
                font-weight: 700;
                padding: 3px 10px;
                border-radius: 999px;
                pointer-events: none;
                white-space: nowrap;
            }

            /* Compact Zero-Scroll Bottom Controls Dock */
            .ps-bottom-dock {
                flex-shrink: 0;
                margin: 2px 6px max(6px, env(safe-area-inset-bottom)) 6px;
                padding: 9px 10px;
                border-radius: 20px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                z-index: 30;
            }
            .ps-tool-panel {
                display: flex;
                flex-direction: column;
                gap: 7px;
            }
            .ps-horiz-strip {
                display: flex;
                align-items: center;
                gap: 6px;
                overflow-x: auto;
                padding: 1px 0;
            }
            .ps-chip-btn {
                padding: 6px 11px;
                border-radius: 11px;
                font-size: 0.72rem;
                font-weight: 700;
                background: var(--bg-elevated);
                color: var(--text-main);
                border: 1px solid var(--border-subtle);
                white-space: nowrap;
                flex-shrink: 0;
            }
            .ps-chip-btn.active {
                background: linear-gradient(135deg, var(--primary), var(--secondary));
                color: #FFFFFF;
                border-color: rgba(255, 255, 255, 0.38);
                box-shadow: 0 4px 12px var(--primary-glow);
            }
            .ps-slider-row {
                display: flex;
                align-items: center;
                gap: 9px;
                padding: 2px 4px;
            }
            .ps-slider-row span {
                font-size: 0.71rem;
                font-weight: 700;
                color: var(--text-muted);
                min-width: 72px;
            }
            .ps-slider-row strong {
                font-size: 0.72rem;
                font-weight: 800;
                color: var(--secondary);
                min-width: 38px;
                text-align: right;
            }
            .ps-range {
                flex: 1;
                accent-color: var(--primary);
                height: 5px;
            }
            .ps-resize-inputs {
                display: flex;
                align-items: center;
                gap: 6px;
            }
            .ps-num-input {
                width: 78px;
                background: var(--bg-elevated);
                color: var(--text-main);
                border: 1px solid var(--border-subtle);
                border-radius: 9px;
                padding: 5px 8px;
                font-size: 0.75rem;
                font-weight: 700;
                text-align: center;
                outline: none;
            }
            .ps-exif-inline-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 5px;
                font-size: 0.71rem;
            }
            .ps-exif-pill {
                background: var(--bg-elevated);
                border: 1px solid var(--border-subtle);
                border-radius: 10px;
                padding: 5px 8px;
                display: flex;
                justify-content: space-between;
                gap: 6px;
            }
            .ps-exif-pill span {
                color: var(--text-muted);
            }

            /* Bottom Mode Tabs + Primary Save Button Row */
            .ps-mode-bar {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 5px;
                padding-top: 4px;
                border-top: 1px solid var(--border-subtle);
            }
            .ps-mode-tabs {
                display: flex;
                gap: 4px;
                flex: 1;
                overflow-x: auto;
            }
            .ps-tab-btn {
                flex: 1;
                padding: 7px 8px;
                border-radius: 11px;
                font-size: 0.71rem;
                font-weight: 800;
                color: var(--text-muted);
                background: transparent;
                text-align: center;
                white-space: nowrap;
            }
            .ps-tab-btn.active {
                background: var(--primary-soft);
                color: var(--primary);
                border: 1px solid rgba(139, 92, 246, 0.4);
            }
            .ps-save-pill-btn {
                padding: 7px 13px;
                border-radius: 11px;
                font-size: 0.73rem;
                font-weight: 800;
                background: linear-gradient(135deg, var(--primary), #6D28D9);
                color: #FFFFFF;
                border: 1px solid rgba(255, 255, 255, 0.35);
                box-shadow: 0 4px 12px var(--primary-glow);
                white-space: nowrap;
                flex-shrink: 0;
            }
        `;
        document.head.appendChild(styleEl);

        const modal = document.createElement('div');
        modal.id = 'pixora-photo-studio-modal';
        modal.className = 'ps-modal hidden';
        modal.innerHTML = `
            <input type="file" id="ps-device-file-input" class="hidden" accept="image/*">

            <!-- ==================== COMPACT HEADER WITH SINGLE 3-DOT (⋮) MENU ==================== -->
            <header class="ps-header glass-panel-4d">
                <div class="ps-header-left">
                    <button class="ps-icon-btn bouncy-press" id="btn-ps-back" title="Exit Editor" aria-label="Back">&larr;</button>
                    <div class="ps-title-wrap">
                        <h3 id="ps-file-title">Photo Editor</h3>
                        <span class="ps-res-pill" id="ps-live-res-pill">0 × 0</span>
                    </div>
                </div>

                <div class="ps-header-right">
                    <button class="ps-icon-btn bouncy-press" id="btn-ps-more-menu" title="Editor Actions" aria-label="Menu" aria-expanded="false">
                        <span style="font-size:1.25rem;line-height:1;">&#8942;</span>
                    </button>
                </div>

                <!-- All Header Actions Inside the 3-Dot (⋮) Liquid Glass Menu -->
                <div id="ps-header-menu" class="ps-menu-popover hidden" role="menu">
                    <button class="oppo-menu-item bouncy-press" data-ps-menu="save-exit">
                        <span class="oppo-ico">💾</span>
                        <span>Save to PIXORA Edited</span>
                    </button>
                    <button class="oppo-menu-item bouncy-press" data-ps-menu="pick-gallery">
                        <span class="oppo-ico">🖼️</span>
                        <span>Pick from Pixora Gallery</span>
                    </button>
                    <button class="oppo-menu-item bouncy-press" data-ps-menu="pick-device">
                        <span class="oppo-ico">📂</span>
                        <span>Open from Device</span>
                    </button>
                    <div class="oppo-menu-divider"></div>
                    <button class="oppo-menu-item bouncy-press" data-ps-menu="strip-exif">
                        <span class="oppo-ico">🛡️</span>
                        <span>Strip EXIF & Save</span>
                    </button>
                    <button class="oppo-menu-item bouncy-press" data-ps-menu="reset-edits">
                        <span class="oppo-ico">↩️</span>
                        <span>Reset All Edits</span>
                    </button>
                    <button class="oppo-menu-item danger bouncy-press" data-ps-menu="discard-exit">
                        <span class="oppo-ico">🚪</span>
                        <span>Exit Without Saving</span>
                    </button>
                </div>
            </header>

            <!-- ==================== LARGE SHARP PHOTO PREVIEW STAGE ==================== -->
            <div class="ps-stage" id="ps-stage">
                <div class="ps-canvas-wrap" id="ps-canvas-wrap">
                    <canvas id="ps-preview-canvas"></canvas>
                    <div id="ps-crop-overlay" class="ps-crop-grid-overlay"></div>
                </div>
                <div class="ps-stage-badge" id="ps-stage-status">Original • Tap tools below to edit</div>
            </div>

            <!-- ==================== COMPACT BOTTOM MOBILE CONTROL DOCK ==================== -->
            <footer class="ps-bottom-dock glass-panel-4d">

                <!-- TAB 1: CROP & ROTATE -->
                <div id="ps-panel-transform" class="ps-tool-panel">
                    <div class="ps-horiz-strip">
                        <button class="ps-chip-btn bouncy-press" id="btn-ps-rot-left">↺ -90°</button>
                        <button class="ps-chip-btn bouncy-press" id="btn-ps-rot-right">↻ +90°</button>
                        <button class="ps-chip-btn bouncy-press" id="btn-ps-flip-h">↔ Flip H</button>
                        <button class="ps-chip-btn bouncy-press" id="btn-ps-flip-v">↕ Flip V</button>
                        <button class="ps-chip-btn bouncy-press active" data-aspect="free">Free</button>
                        <button class="ps-chip-btn bouncy-press" data-aspect="1:1">1:1</button>
                        <button class="ps-chip-btn bouncy-press" data-aspect="4:3">4:3</button>
                        <button class="ps-chip-btn bouncy-press" data-aspect="16:9">16:9</button>
                        <button class="ps-chip-btn bouncy-press" data-aspect="9:16">9:16</button>
                    </div>
                    <div class="ps-slider-row">
                        <span>Zoom Crop</span>
                        <input type="range" id="ps-zoom-crop-slider" class="ps-range" min="100" max="200" value="100">
                        <strong id="ps-zoom-crop-val">100%</strong>
                    </div>
                </div>

                <!-- TAB 2: FILTERS & ADJUST -->
                <div id="ps-panel-adjust" class="ps-tool-panel hidden">
                    <div class="ps-horiz-strip" id="ps-filter-preset-strip"></div>
                    <div class="ps-horiz-strip" id="ps-adjust-param-strip">
                        <button class="ps-chip-btn bouncy-press active" data-adj="brightness">☀️ Brightness</button>
                        <button class="ps-chip-btn bouncy-press" data-adj="contrast">◐ Contrast</button>
                        <button class="ps-chip-btn bouncy-press" data-adj="saturation">🎨 Saturation</button>
                        <button class="ps-chip-btn bouncy-press" data-adj="warmth">🔥 Warmth</button>
                    </div>
                    <div class="ps-slider-row">
                        <span id="ps-active-adj-label">Brightness</span>
                        <input type="range" id="ps-active-adj-slider" class="ps-range" min="30" max="170" value="100">
                        <strong id="ps-active-adj-val">100%</strong>
                    </div>
                </div>

                <!-- TAB 3: RESIZE & COMPRESS -->
                <div id="ps-panel-resize" class="ps-tool-panel hidden">
                    <div class="ps-horiz-strip">
                        <div class="ps-resize-inputs">
                            <input type="number" id="ps-input-width" class="ps-num-input" placeholder="W" min="32" max="8000">
                            <span style="font-size:0.75rem;color:var(--text-muted);">&times;</span>
                            <input type="number" id="ps-input-height" class="ps-num-input" placeholder="H" min="32" max="8000">
                        </div>
                        <button class="ps-chip-btn bouncy-press" data-scale-preset="1">100%</button>
                        <button class="ps-chip-btn bouncy-press" data-scale-preset="0.75">75%</button>
                        <button class="ps-chip-btn bouncy-press" data-scale-preset="0.5">50%</button>
                        <button class="ps-chip-btn bouncy-press active" data-fmt="image/jpeg">JPG</button>
                        <button class="ps-chip-btn bouncy-press" data-fmt="image/png">PNG</button>
                        <button class="ps-chip-btn bouncy-press" data-fmt="image/webp">WEBP</button>
                    </div>
                    <div class="ps-slider-row">
                        <span>Quality</span>
                        <input type="range" id="ps-quality-slider" class="ps-range" min="15" max="100" value="92">
                        <strong id="ps-quality-val">92%</strong>
                    </div>
                </div>

                <!-- TAB 4: EXIF & METADATA -->
                <div id="ps-panel-exif" class="ps-tool-panel hidden">
                    <div class="ps-exif-inline-grid">
                        <div class="ps-exif-pill"><span>Folder</span><strong id="ps-exif-folder">Gallery</strong></div>
                        <div class="ps-exif-pill"><span>Megapixels</span><strong id="ps-exif-mp">-</strong></div>
                        <div class="ps-exif-pill"><span>Format</span><strong id="ps-exif-mime">JPEG</strong></div>
                        <div class="ps-exif-pill"><span>Output</span><strong>PIXORA Edited</strong></div>
                    </div>
                </div>

                <!-- Bottom Mode Switcher & Save Button -->
                <div class="ps-mode-bar">
                    <div class="ps-mode-tabs">
                        <button class="ps-tab-btn bouncy-press active" data-pstab="transform">Crop</button>
                        <button class="ps-tab-btn bouncy-press" data-pstab="adjust">Filters</button>
                        <button class="ps-tab-btn bouncy-press" data-pstab="resize">Resize</button>
                        <button class="ps-tab-btn bouncy-press" data-pstab="exif">EXIF</button>
                    </div>
                    <button class="ps-save-pill-btn bouncy-press" id="btn-ps-save-quick">Save & Exit</button>
                </div>

            </footer>

            <!-- Save & Exit Confirmation Modal when tapping Back with unsaved edits -->
            <div id="ps-exit-confirm-modal" class="modal-overlay hidden">
                <div class="modal-dialog glass-panel-4d">
                    <h3>Save Edited Photo?</h3>
                    <p>Save your edited photo as a new file in the <strong>PIXORA Edited</strong> folder before exiting?</p>
                    <div class="delete-choice-stack">
                        <button class="btn-primary bouncy-press" id="btn-ps-confirm-save-exit" style="width:100%;justify-content:center;">
                            💾 Save to PIXORA Edited & Exit
                        </button>
                        <button class="btn-danger bouncy-press" id="btn-ps-confirm-discard" style="width:100%;justify-content:center;">
                            Discard Changes & Exit
                        </button>
                        <button class="btn-secondary bouncy-press" id="btn-ps-cancel-exit" style="width:100%;justify-content:center;">
                            Keep Editing
                        </button>
                    </div>
                </div>
            </div>

            <!-- In-App Pixora Gallery Picker Drawer -->
            <div id="ps-gallery-drawer" class="modal-overlay hidden">
                <div class="modal-dialog modal-large glass-panel-4d">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                        <div>
                            <h3>Pick Photo from Gallery</h3>
                            <p style="margin:0;">Tap any photo to load it into Photo Editor</p>
                        </div>
                        <button class="btn-secondary btn-sm bouncy-press" id="btn-close-ps-drawer">Close</button>
                    </div>
                    <div id="ps-gallery-drawer-grid" class="photo-grid" style="max-height:58dvh;overflow-y:auto;"></div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);
        renderFilterPresetChips();
        bindStudioEvents();
    }

    function renderFilterPresetChips() {
        const strip = document.getElementById('ps-filter-preset-strip');
        if (!strip) return;
        strip.innerHTML = FILTER_PRESETS.map(p => `
            <button class="ps-chip-btn bouncy-press ${p.id === editState.filterPreset ? 'active' : ''}" data-preset="${p.id}">
                ${p.label}
            </button>
        `).join('');

        strip.querySelectorAll('[data-preset]').forEach(btn => {
            btn.addEventListener('click', () => {
                const pid = btn.getAttribute('data-preset');
                const found = FILTER_PRESETS.find(f => f.id === pid);
                if (!found) return;
                editState.filterPreset = found.id;
                editState.brightness = found.brightness;
                editState.contrast = found.contrast;
                editState.saturation = found.saturation;
                editState.warmth = found.warmth;
                isDirty = (found.id !== 'normal');

                strip.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('active', b.getAttribute('data-preset') === pid));
                syncActiveAdjustSliderUI();
                renderPreviewCanvas();
            });
        });
    }

    function syncActiveAdjustSliderUI() {
        const labelEl = document.getElementById('ps-active-adj-label');
        const sliderEl = document.getElementById('ps-active-adj-slider');
        const valEl = document.getElementById('ps-active-adj-val');
        if (!sliderEl || !labelEl || !valEl) return;

        const titles = {
            brightness: 'Brightness',
            contrast: 'Contrast',
            saturation: 'Saturation',
            warmth: 'Warmth'
        };
        labelEl.textContent = titles[activeAdjustParam] || 'Brightness';

        if (activeAdjustParam === 'warmth') {
            sliderEl.min = '-60';
            sliderEl.max = '60';
            sliderEl.value = String(editState.warmth);
            valEl.textContent = `${editState.warmth > 0 ? '+' : ''}${editState.warmth}`;
        } else {
            sliderEl.min = '20';
            sliderEl.max = '180';
            const v = editState[activeAdjustParam];
            sliderEl.value = String(v);
            valEl.textContent = `${v}%`;
        }
    }

    async function open(initialMode = 'transform', mediaItem = null) {
        injectStudioUI();
        const modal = document.getElementById('pixora-photo-studio-modal');
        if (modal) modal.classList.remove('hidden');

        closeHeaderMenu();
        const modeMap = {
            transform: 'transform',
            crop: 'transform',
            adjust: 'adjust',
            filters: 'adjust',
            compress: 'resize',
            resize: 'resize',
            exif: 'exif'
        };
        switchToolTab(modeMap[initialMode] || 'transform');

        if (mediaItem) {
            await loadMediaItemIntoEditor(mediaItem);
        } else if (!isImageLoaded && window.PixoraMediaBridge) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            const firstPhoto = all.find(m => m.type === 'image');
            if (firstPhoto) {
                await loadMediaItemIntoEditor(firstPhoto);
            }
        } else {
            renderPreviewCanvas();
        }
    }

    function close() {
        closeHeaderMenu();
        document.getElementById('ps-exit-confirm-modal')?.classList.add('hidden');
        document.getElementById('ps-gallery-drawer')?.classList.add('hidden');
        document.getElementById('pixora-photo-studio-modal')?.classList.add('hidden');
    }

    function isOpen() {
        const modal = document.getElementById('pixora-photo-studio-modal');
        return Boolean(modal && !modal.classList.contains('hidden'));
    }

    function isHeaderMenuOpen() {
        const menu = document.getElementById('ps-header-menu');
        return Boolean(menu && !menu.classList.contains('hidden'));
    }

    function closeHeaderMenu() {
        document.getElementById('ps-header-menu')?.classList.add('hidden');
        document.getElementById('btn-ps-more-menu')?.setAttribute('aria-expanded', 'false');
    }

    function handleBackOrExitRequest() {
        if (isHeaderMenuOpen()) {
            closeHeaderMenu();
            return true;
        }
        const drawer = document.getElementById('ps-gallery-drawer');
        if (drawer && !drawer.classList.contains('hidden')) {
            drawer.classList.add('hidden');
            return true;
        }
        const confirmModal = document.getElementById('ps-exit-confirm-modal');
        if (confirmModal && !confirmModal.classList.contains('hidden')) {
            confirmModal.classList.add('hidden');
            return true;
        }
        if (isDirty && isImageLoaded) {
            confirmModal?.classList.remove('hidden');
            return true;
        }
        close();
        return true;
    }

    function switchToolTab(tabId) {
        activeToolTab = tabId;
        ['transform', 'adjust', 'resize', 'exif'].forEach(id => {
            document.getElementById(`ps-panel-${id}`)?.classList.toggle('hidden', id !== tabId);
        });
        document.querySelectorAll('.ps-tab-btn[data-pstab]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-pstab') === tabId);
        });

        const cropOverlay = document.getElementById('ps-crop-overlay');
        if (cropOverlay) {
            cropOverlay.classList.toggle('active', tabId === 'transform' && editState.aspectRatio !== 'free');
        }
        updateCropOverlayBounds();
    }

    async function loadMediaItemIntoEditor(item) {
        if (!item) return;
        currentMediaItem = item;
        const url = item.fullUrl || item.uri || item.thumbUrl;

        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                sourceImage = img;
                isImageLoaded = true;
                resetEditStateToSource();
                const titleEl = document.getElementById('ps-file-title');
                if (titleEl) titleEl.textContent = (item.name || 'Photo').slice(0, 22);
                renderPreviewCanvas();
                resolve(true);
            };
            img.onerror = () => {
                window.showToast?.('Could not load image for editing');
                resolve(false);
            };
            img.src = url;
        });
    }

    function resetEditStateToSource() {
        const w = sourceImage.naturalWidth || sourceImage.width || 1920;
        const h = sourceImage.naturalHeight || sourceImage.height || 1080;

        editState.rotation = 0;
        editState.flipH = 1;
        editState.flipV = 1;
        editState.aspectRatio = 'free';
        editState.zoomCrop = 100;
        editState.filterPreset = 'normal';
        editState.brightness = 100;
        editState.contrast = 100;
        editState.saturation = 100;
        editState.warmth = 0;
        editState.targetWidth = w;
        editState.targetHeight = h;
        editState.outputFormat = 'image/jpeg';
        editState.quality = 0.92;
        isDirty = false;

        // Sync UI controls
        const zSlider = document.getElementById('ps-zoom-crop-slider');
        const zVal = document.getElementById('ps-zoom-crop-val');
        if (zSlider) zSlider.value = '100';
        if (zVal) zVal.textContent = '100%';

        document.querySelectorAll('[data-aspect]').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-aspect') === 'free');
        });
        document.querySelectorAll('[data-preset]').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-preset') === 'normal');
        });
        syncActiveAdjustSliderUI();
        updateDimensionInputsUI();
    }

    function computeCropBox(srcW, srcH) {
        let cropW = srcW;
        let cropH = srcH;

        if (editState.aspectRatio !== 'free') {
            const parts = editState.aspectRatio.split(':').map(Number);
            const targetRatio = parts[0] / parts[1];
            const currentRatio = srcW / srcH;

            if (currentRatio > targetRatio) {
                cropH = srcH;
                cropW = Math.round(srcH * targetRatio);
            } else {
                cropW = srcW;
                cropH = Math.round(srcW / targetRatio);
            }
        }

        const zoomFactor = Math.max(1, editState.zoomCrop / 100);
        cropW = Math.max(16, Math.round(cropW / zoomFactor));
        cropH = Math.max(16, Math.round(cropH / zoomFactor));

        const sx = Math.round((srcW - cropW) / 2);
        const sy = Math.round((srcH - cropH) / 2);

        return { sx, sy, cropW, cropH };
    }

    function updateDimensionInputsUI() {
        const wInp = document.getElementById('ps-input-width');
        const hInp = document.getElementById('ps-input-height');
        if (wInp) wInp.value = String(editState.targetWidth);
        if (hInp) hInp.value = String(editState.targetHeight);
    }

    /**
     * Renders the edited image onto a target canvas.
     * For preview: caps at 1600px on longest side for instant 60fps responsiveness while staying crisp on high-DPI phones.
     * For final save: renders at full targetWidth x targetHeight resolution.
     */
    function renderEditedToCanvas(targetCanvas, isFinalExport = false) {
        if (!isImageLoaded || !targetCanvas) return;

        const srcW = sourceImage.naturalWidth || sourceImage.width || 1920;
        const srcH = sourceImage.naturalHeight || sourceImage.height || 1080;
        const { sx, sy, cropW, cropH } = computeCropBox(srcW, srcH);

        const isRotated90 = Math.abs(editState.rotation) % 180 === 90;
        const baseOutW = editState.targetWidth || (isRotated90 ? cropH : cropW);
        const baseOutH = editState.targetHeight || (isRotated90 ? cropW : cropH);

        let outW = baseOutW;
        let outH = baseOutH;

        if (!isFinalExport) {
            const maxPreviewDim = Math.min(1800, Math.round(Math.max(window.innerWidth, window.innerHeight) * (window.devicePixelRatio || 2)));
            if (Math.max(outW, outH) > maxPreviewDim) {
                const scale = maxPreviewDim / Math.max(outW, outH);
                outW = Math.max(16, Math.round(outW * scale));
                outH = Math.max(16, Math.round(outH * scale));
            }
        }

        targetCanvas.width = outW;
        targetCanvas.height = outH;

        const ctx = targetCanvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, outW, outH);

        if (editState.outputFormat === 'image/jpeg') {
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, outW, outH);
        }

        ctx.save();

        // Apply CSS canvas filter for Brightness, Contrast, Saturation & Warmth
        const sepiaAmt = editState.warmth > 0 ? Math.min(45, editState.warmth) : 0;
        const hueRot = editState.warmth < 0 ? `${editState.warmth * 1.2}deg` : '0deg';
        ctx.filter = `brightness(${editState.brightness}%) contrast(${editState.contrast}%) saturate(${editState.saturation}%) sepia(${sepiaAmt}%) hue-rotate(${hueRot})`;

        ctx.translate(outW / 2, outH / 2);
        ctx.rotate((editState.rotation * Math.PI) / 180);
        ctx.scale(editState.flipH, editState.flipV);

        const drawW = isRotated90 ? outH : outW;
        const drawH = isRotated90 ? outW : outH;

        ctx.drawImage(sourceImage, sx, sy, cropW, cropH, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
    }

    function renderPreviewCanvas() {
        const canvas = document.getElementById('ps-preview-canvas');
        if (!canvas || !isImageLoaded) return;

        renderEditedToCanvas(canvas, false);
        updateCropOverlayBounds();

        const resPill = document.getElementById('ps-live-res-pill');
        if (resPill) {
            resPill.textContent = `${editState.targetWidth} × ${editState.targetHeight}`;
        }

        const mp = ((editState.targetWidth * editState.targetHeight) / 1000000).toFixed(1);
        const fmtName = editState.outputFormat.replace('image/', '').toUpperCase();
        const statusEl = document.getElementById('ps-stage-status');
        if (statusEl) {
            statusEl.textContent = `${editState.targetWidth}×${editState.targetHeight} (${mp} MP) • ${fmtName} ${Math.round(editState.quality * 100)}%`;
        }

        const exifFolder = document.getElementById('ps-exif-folder');
        const exifMp = document.getElementById('ps-exif-mp');
        const exifMime = document.getElementById('ps-exif-mime');
        if (exifFolder) exifFolder.textContent = currentMediaItem?.folder || 'Gallery';
        if (exifMp) exifMp.textContent = `${mp} MP`;
        if (exifMime) exifMime.textContent = fmtName;
    }

    function updateCropOverlayBounds() {
        const canvas = document.getElementById('ps-preview-canvas');
        const overlay = document.getElementById('ps-crop-overlay');
        if (!canvas || !overlay) return;

        const rect = canvas.getBoundingClientRect();
        const parentRect = canvas.parentElement.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        overlay.style.width = `${rect.width}px`;
        overlay.style.height = `${rect.height}px`;
        overlay.style.left = `${rect.left - parentRect.left}px`;
        overlay.style.top = `${rect.top - parentRect.top}px`;
        overlay.classList.toggle('active', activeToolTab === 'transform' && (editState.aspectRatio !== 'free' || editState.zoomCrop > 100));
    }

    /* ======================================================================
       SAVE & EXIT TO "PIXORA Edited" FOLDER (NEVER OVERWRITES ORIGINAL)
       ====================================================================== */
    async function saveToPixoraEditedAndExit() {
        if (!isImageLoaded) {
            window.showToast?.('Load a photo first');
            return;
        }

        closeHeaderMenu();
        document.getElementById('ps-exit-confirm-modal')?.classList.add('hidden');
        window.showToast?.('Saving to "PIXORA Edited"...');

        const exportCanvas = document.createElement('canvas');
        renderEditedToCanvas(exportCanvas, true);

        const extMap = {
            'image/jpeg': 'jpg',
            'image/png': 'png',
            'image/webp': 'webp'
        };
        const ext = extMap[editState.outputFormat] || 'jpg';
        const origBase = (currentMediaItem?.name || 'Photo')
            .replace(/\.[^/.]+$/, '')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 28);
        const timestamp = Date.now();
        const newFileName = `PIXORA_Edited_${origBase}_${timestamp}.${ext}`;

        const dataUrl = exportCanvas.toDataURL(editState.outputFormat, editState.quality);

        try {
            let savedItem = null;
            if (window.PixoraMediaBridge && window.PixoraMediaBridge.saveEditedPhotoToGallery) {
                savedItem = await window.PixoraMediaBridge.saveEditedPhotoToGallery({
                    dataUrl,
                    fileName: newFileName,
                    mimeType: editState.outputFormat,
                    width: exportCanvas.width,
                    height: exportCanvas.height
                });
            }

            // Also ensure a custom/virtual album entry for "PIXORA Edited" is registered
            if (window.PixoraStorage && savedItem) {
                const customAlbums = PixoraStorage.getCustomAlbums();
                let editedAlb = customAlbums.find(a => a.name.toLowerCase() === 'pixora edited');
                if (!editedAlb) {
                    editedAlb = PixoraStorage.createCustomAlbum('PIXORA Edited');
                }
                if (editedAlb) {
                    PixoraStorage.addMediaToCustomAlbum(editedAlb.id, savedItem.uri);
                }
            }

            if (window.PixoraApp && window.PixoraApp.addSavedMediaItem && savedItem) {
                window.PixoraApp.addSavedMediaItem(savedItem);
            } else if (window.PixoraApp && window.PixoraApp.refreshUI) {
                window.PixoraApp.refreshUI();
            }

            isDirty = false;
            close();
            window.showToast?.(`✓ Saved to "PIXORA Edited" (${newFileName})`);
        } catch (err) {
            console.error('Save error:', err);
            window.showToast?.('Failed to save edited photo');
        }
    }

    async function openGalleryPickerDrawer() {
        closeHeaderMenu();
        const drawer = document.getElementById('ps-gallery-drawer');
        const grid = document.getElementById('ps-gallery-drawer-grid');
        if (!drawer || !grid) return;

        drawer.classList.remove('hidden');
        grid.innerHTML = '<p style="grid-column:1/-1;padding:12px;">Loading gallery photos...</p>';

        let photos = [];
        if (window.PixoraMediaBridge) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            photos = all.filter(m => m.type === 'image');
        }

        if (photos.length === 0) {
            grid.innerHTML = '<p style="grid-column:1/-1;padding:12px;">No photos found.</p>';
            return;
        }

        grid.innerHTML = '';
        photos.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">`;
            tile.addEventListener('click', async () => {
                drawer.classList.add('hidden');
                await loadMediaItemIntoEditor(item);
                window.showToast?.(`Loaded "${item.name}"`);
            });
            grid.appendChild(tile);
        });
    }

    function bindStudioEvents() {
        // Back / Exit button
        document.getElementById('btn-ps-back')?.addEventListener('click', () => {
            handleBackOrExitRequest();
        });

        // Exit Confirmation Dialog Buttons
        document.getElementById('btn-ps-confirm-save-exit')?.addEventListener('click', saveToPixoraEditedAndExit);
        document.getElementById('btn-ps-confirm-discard')?.addEventListener('click', () => {
            isDirty = false;
            close();
        });
        document.getElementById('btn-ps-cancel-exit')?.addEventListener('click', () => {
            document.getElementById('ps-exit-confirm-modal')?.classList.add('hidden');
        });

        // 3-Dot Header Menu Toggle
        const btnMore = document.getElementById('btn-ps-more-menu');
        const menuPopover = document.getElementById('ps-header-menu');
        btnMore?.addEventListener('click', (e) => {
            e.stopPropagation();
            const willOpen = menuPopover.classList.contains('hidden');
            menuPopover.classList.toggle('hidden', !willOpen);
            btnMore.setAttribute('aria-expanded', String(willOpen));
        });

        document.addEventListener('click', (e) => {
            if (isHeaderMenuOpen() && !e.target.closest('#ps-header-menu') && !e.target.closest('#btn-ps-more-menu')) {
                closeHeaderMenu();
            }
        });

        // 3-Dot Menu Actions
        document.querySelectorAll('#ps-header-menu [data-ps-menu]').forEach(btn => {
            btn.addEventListener('click', () => {
                const act = btn.getAttribute('data-ps-menu');
                closeHeaderMenu();
                switch (act) {
                    case 'save-exit':
                    case 'strip-exif':
                        saveToPixoraEditedAndExit();
                        break;
                    case 'pick-gallery':
                        openGalleryPickerDrawer();
                        break;
                    case 'pick-device': {
                        const inp = document.getElementById('ps-device-file-input');
                        if (inp) { inp.value = ''; inp.click(); }
                        break;
                    }
                    case 'reset-edits':
                        resetEditStateToSource();
                        renderPreviewCanvas();
                        window.showToast?.('Edits reset to original');
                        break;
                    case 'discard-exit':
                        isDirty = false;
                        close();
                        break;
                }
            });
        });

        // Device File Input
        document.getElementById('ps-device-file-input')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const objUrl = URL.createObjectURL(file);
            await loadMediaItemIntoEditor({
                id: 'local_' + Date.now(),
                uri: objUrl,
                name: file.name,
                folder: 'Device',
                type: 'image',
                sizeBytes: file.size,
                fullUrl: objUrl,
                thumbUrl: objUrl
            });
        });

        document.getElementById('btn-close-ps-drawer')?.addEventListener('click', () => {
            document.getElementById('ps-gallery-drawer')?.classList.add('hidden');
        });

        // Bottom Mode Tabs
        document.querySelectorAll('.ps-tab-btn[data-pstab]').forEach(btn => {
            btn.addEventListener('click', () => {
                switchToolTab(btn.getAttribute('data-pstab'));
            });
        });

        // Quick Save & Exit Button
        document.getElementById('btn-ps-save-quick')?.addEventListener('click', saveToPixoraEditedAndExit);

        // Rotate & Flip Controls
        document.getElementById('btn-ps-rot-left')?.addEventListener('click', () => {
            editState.rotation = (editState.rotation - 90) % 360;
            const tmp = editState.targetWidth;
            editState.targetWidth = editState.targetHeight;
            editState.targetHeight = tmp;
            isDirty = true;
            updateDimensionInputsUI();
            renderPreviewCanvas();
        });

        document.getElementById('btn-ps-rot-right')?.addEventListener('click', () => {
            editState.rotation = (editState.rotation + 90) % 360;
            const tmp = editState.targetWidth;
            editState.targetWidth = editState.targetHeight;
            editState.targetHeight = tmp;
            isDirty = true;
            updateDimensionInputsUI();
            renderPreviewCanvas();
        });

        document.getElementById('btn-ps-flip-h')?.addEventListener('click', () => {
            editState.flipH *= -1;
            isDirty = true;
            renderPreviewCanvas();
        });

        document.getElementById('btn-ps-flip-v')?.addEventListener('click', () => {
            editState.flipV *= -1;
            isDirty = true;
            renderPreviewCanvas();
        });

        // Aspect Ratio Crop Chips
        document.querySelectorAll('[data-aspect]').forEach(btn => {
            btn.addEventListener('click', () => {
                editState.aspectRatio = btn.getAttribute('data-aspect');
                isDirty = true;
                document.querySelectorAll('[data-aspect]').forEach(b => {
                    b.classList.toggle('active', b.getAttribute('data-aspect') === editState.aspectRatio);
                });
                const srcW = sourceImage.naturalWidth || sourceImage.width || 1920;
                const srcH = sourceImage.naturalHeight || sourceImage.height || 1080;
                const { cropW, cropH } = computeCropBox(srcW, srcH);
                const isRot90 = Math.abs(editState.rotation) % 180 === 90;
                editState.targetWidth = isRot90 ? cropH : cropW;
                editState.targetHeight = isRot90 ? cropW : cropH;
                updateDimensionInputsUI();
                renderPreviewCanvas();
            });
        });

        // Zoom Crop Slider
        document.getElementById('ps-zoom-crop-slider')?.addEventListener('input', (e) => {
            editState.zoomCrop = Number(e.target.value) || 100;
            isDirty = true;
            const lbl = document.getElementById('ps-zoom-crop-val');
            if (lbl) lbl.textContent = `${editState.zoomCrop}%`;
            const srcW = sourceImage.naturalWidth || sourceImage.width || 1920;
            const srcH = sourceImage.naturalHeight || sourceImage.height || 1080;
            const { cropW, cropH } = computeCropBox(srcW, srcH);
            const isRot90 = Math.abs(editState.rotation) % 180 === 90;
            editState.targetWidth = isRot90 ? cropH : cropW;
            editState.targetHeight = isRot90 ? cropW : cropH;
            updateDimensionInputsUI();
            renderPreviewCanvas();
        });

        // Adjust Parameter Chips
        document.querySelectorAll('#ps-adjust-param-strip [data-adj]').forEach(btn => {
            btn.addEventListener('click', () => {
                activeAdjustParam = btn.getAttribute('data-adj');
                document.querySelectorAll('#ps-adjust-param-strip [data-adj]').forEach(b => {
                    b.classList.toggle('active', b.getAttribute('data-adj') === activeAdjustParam);
                });
                syncActiveAdjustSliderUI();
            });
        });

        // Unified Adjust Slider
        document.getElementById('ps-active-adj-slider')?.addEventListener('input', (e) => {
            const val = Number(e.target.value);
            editState[activeAdjustParam] = val;
            isDirty = true;
            const valEl = document.getElementById('ps-active-adj-val');
            if (valEl) {
                valEl.textContent = activeAdjustParam === 'warmth'
                    ? `${val > 0 ? '+' : ''}${val}`
                    : `${val}%`;
            }
            renderPreviewCanvas();
        });

        // Resize Inputs & Scale Presets
        const wInput = document.getElementById('ps-input-width');
        const hInput = document.getElementById('ps-input-height');

        wInput?.addEventListener('change', () => {
            const newW = Math.max(32, Math.min(8000, Number(wInput.value) || editState.targetWidth));
            const ratio = (editState.targetHeight || 1) / (editState.targetWidth || 1);
            editState.targetWidth = newW;
            if (editState.lockAspect) {
                editState.targetHeight = Math.max(32, Math.round(newW * ratio));
            }
            isDirty = true;
            updateDimensionInputsUI();
            renderPreviewCanvas();
        });

        hInput?.addEventListener('change', () => {
            const newH = Math.max(32, Math.min(8000, Number(hInput.value) || editState.targetHeight));
            const ratio = (editState.targetWidth || 1) / (editState.targetHeight || 1);
            editState.targetHeight = newH;
            if (editState.lockAspect) {
                editState.targetWidth = Math.max(32, Math.round(newH * ratio));
            }
            isDirty = true;
            updateDimensionInputsUI();
            renderPreviewCanvas();
        });

        document.querySelectorAll('[data-scale-preset]').forEach(btn => {
            btn.addEventListener('click', () => {
                const factor = parseFloat(btn.getAttribute('data-scale-preset')) || 1;
                const srcW = sourceImage.naturalWidth || sourceImage.width || 1920;
                const srcH = sourceImage.naturalHeight || sourceImage.height || 1080;
                const { cropW, cropH } = computeCropBox(srcW, srcH);
                const isRot90 = Math.abs(editState.rotation) % 180 === 90;
                editState.targetWidth = Math.max(32, Math.round((isRot90 ? cropH : cropW) * factor));
                editState.targetHeight = Math.max(32, Math.round((isRot90 ? cropW : cropH) * factor));
                isDirty = true;
                updateDimensionInputsUI();
                renderPreviewCanvas();
            });
        });

        // Output Format Chips
        document.querySelectorAll('[data-fmt]').forEach(btn => {
            btn.addEventListener('click', () => {
                editState.outputFormat = btn.getAttribute('data-fmt');
                isDirty = true;
                document.querySelectorAll('[data-fmt]').forEach(b => {
                    b.classList.toggle('active', b.getAttribute('data-fmt') === editState.outputFormat);
                });
                renderPreviewCanvas();
            });
        });

        // Quality Slider
        document.getElementById('ps-quality-slider')?.addEventListener('input', (e) => {
            const val = Number(e.target.value) || 92;
            editState.quality = val / 100;
            isDirty = true;
            const qVal = document.getElementById('ps-quality-val');
            if (qVal) qVal.textContent = `${val}%`;
            renderPreviewCanvas();
        });

        window.addEventListener('resize', () => {
            if (isOpen()) updateCropOverlayBounds();
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectStudioUI();
        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="photo-editor"], [data-tool="exif-inspector"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                const isExif = trigger.getAttribute('data-tool') === 'exif-inspector';
                open(isExif ? 'exif' : 'transform');
            }
        }, true);
    });

    const api = {
        open,
        close,
        isOpen,
        handleBackOrExitRequest,
        saveToPixoraEditedAndExit
    };

    window.PixoraPhotoStudio = api;
    return api;
})();
