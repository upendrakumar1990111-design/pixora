/**
 * PIXORA v5.0 – Complete Multi-Format Image Converter Studio (web/js/converter.js)
 * - Supports JPG, JPEG, PNG, WEBP, and 24-bit Binary BMP conversions
 * - In-App Pixora Gallery Picker + Device File Picker
 * - Live Preview, Quality Slider, Resolution Scaling, Progress Bar & Batch Download/Share
 */

const PixoraConverter = (() => {
    let queue = []; // [{ id, name, srcUrl, origBytes, origW, origH, convertedBlob, convertedUrl, outName, outW, outH }]
    let targetExt = 'jpg'; // 'jpg' | 'jpeg' | 'png' | 'webp' | 'bmp'
    let quality = 0.88;
    let scaleFactor = 1.0;

    function injectConverterUI() {
        if (document.getElementById('pixora-converter-modal')) return;

        // Clean up any legacy converter modal
        document.getElementById('converter-modal')?.remove();

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-converter-styles';
        styleEl.textContent = `
            .conv-studio-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #070A12);
                color: var(--text-main, #F8FAFC);
                z-index: 232;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                animation: bouncyTabEnter 0.24s cubic-bezier(0.34, 1.56, 0.64, 1);
            }
            .conv-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                margin: 6px 8px;
                padding: 9px 13px;
                border-radius: 18px;
            }
            .conv-body {
                flex: 1;
                overflow-y: auto;
                padding: 10px 12px 32px 12px;
                max-width: 880px;
                width: 100%;
                margin: 0 auto;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .conv-card {
                background: var(--glass-reflection), var(--bg-surface);
                border: 1px solid var(--border-subtle);
                border-top: 1px solid var(--border-shine);
                border-radius: 18px;
                padding: 14px;
                box-shadow: var(--shadow-card);
                display: flex;
                flex-direction: column;
                gap: 11px;
            }
            .conv-format-pills {
                display: flex;
                flex-wrap: wrap;
                gap: 7px;
            }
            .conv-fmt-btn {
                padding: 8px 15px;
                border-radius: 12px;
                font-size: 0.78rem;
                font-weight: 800;
                background: var(--bg-elevated);
                color: var(--text-muted);
                border: 1px solid var(--border-subtle);
            }
            .conv-fmt-btn.active {
                background: linear-gradient(135deg, var(--primary), var(--secondary));
                color: #FFFFFF;
                border-color: rgba(255, 255, 255, 0.38);
                box-shadow: 0 5px 14px var(--primary-glow);
            }
            .conv-controls-grid {
                display: grid;
                grid-template-columns: 1fr;
                gap: 10px;
            }
            @media (min-width: 560px) {
                .conv-controls-grid {
                    grid-template-columns: 1fr 1fr;
                }
            }
            .conv-field {
                display: flex;
                flex-direction: column;
                gap: 5px;
            }
            .conv-field label {
                font-size: 0.73rem;
                font-weight: 700;
                color: var(--text-muted);
                display: flex;
                justify-content: space-between;
            }
            .conv-select, .conv-slider {
                width: 100%;
                background: var(--bg-elevated);
                color: var(--text-main);
                border: 1px solid var(--border-subtle);
                border-radius: 11px;
                padding: 8px 10px;
                font-size: 0.81rem;
                font-family: inherit;
                outline: none;
            }
            .conv-slider {
                padding: 4px 0;
                accent-color: var(--primary);
            }
            .conv-progress-wrap {
                display: flex;
                flex-direction: column;
                gap: 5px;
            }
            .conv-queue-list {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .conv-item-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                background: var(--bg-elevated);
                border: 1px solid var(--border-subtle);
                border-radius: 14px;
                padding: 8px 11px;
            }
            .conv-item-left {
                display: flex;
                align-items: center;
                gap: 10px;
                min-width: 0;
            }
            .conv-thumb {
                width: 48px;
                height: 48px;
                border-radius: 10px;
                object-fit: cover;
                background: var(--bg-secondary);
                flex-shrink: 0;
                cursor: pointer;
            }
            .conv-meta {
                min-width: 0;
            }
            .conv-meta strong {
                display: block;
                font-size: 0.8rem;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .conv-meta span {
                font-size: 0.69rem;
                color: var(--text-muted);
                display: block;
            }
            .conv-item-actions {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-shrink: 0;
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-converter-modal';
        modalEl.className = 'conv-studio-modal hidden';
        modalEl.innerHTML = `
            <input type="file" id="conv-file-input" class="hidden" multiple accept="image/*">

            <header class="conv-header glass-panel-4d">
                <div style="display:flex;align-items:center;gap:10px;">
                    <button class="icon-btn bouncy-press" id="btn-close-converter" title="Back">&larr;</button>
                    <div>
                        <h3 style="font-size:1rem;font-weight:800;">Image Converter Studio</h3>
                        <span style="font-size:0.7rem;color:var(--text-muted);">JPG • JPEG • PNG • WEBP • BMP</span>
                    </div>
                </div>
                <span class="runtime-pill">Offline Engine</span>
            </header>

            <div class="conv-body">
                <!-- 1. Select Files & Target Format -->
                <div class="conv-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">1. Select Images to Convert</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Pick photos from Pixora Gallery or browse your device files</p>
                        </div>
                        <div style="display:flex;gap:7px;flex-wrap:wrap;">
                            <button class="btn-primary btn-sm bouncy-press" id="btn-conv-pick-gallery">+ From Gallery</button>
                            <button class="btn-secondary btn-sm bouncy-press" id="btn-conv-pick-device">+ Device Files</button>
                            <button class="btn-danger btn-sm bouncy-press" id="btn-conv-clear">Clear</button>
                        </div>
                    </div>

                    <div>
                        <label style="font-size:0.73rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:6px;">2. Choose Target Output Format</label>
                        <div class="conv-format-pills" id="conv-format-pills">
                            <button class="conv-fmt-btn bouncy-press active" data-ext="jpg">JPG</button>
                            <button class="conv-fmt-btn bouncy-press" data-ext="jpeg">JPEG</button>
                            <button class="conv-fmt-btn bouncy-press" data-ext="png">PNG</button>
                            <button class="conv-fmt-btn bouncy-press" data-ext="webp">WEBP</button>
                            <button class="conv-fmt-btn bouncy-press" data-ext="bmp">BMP</button>
                        </div>
                    </div>

                    <div class="conv-controls-grid">
                        <div class="conv-field">
                            <label>
                                <span>Compression Quality</span>
                                <strong id="conv-quality-label">88%</strong>
                            </label>
                            <input type="range" id="conv-quality-slider" class="conv-slider" min="10" max="100" value="88">
                        </div>
                        <div class="conv-field">
                            <label><span>Resolution Scaling</span></label>
                            <select id="conv-scale-select" class="conv-select">
                                <option value="1">100% (Original Resolution)</option>
                                <option value="0.75">75% (High Quality Scale)</option>
                                <option value="0.5">50% (Compact Size)</option>
                                <option value="0.25">25% (Thumbnail Scale)</option>
                            </select>
                        </div>
                    </div>

                    <!-- Conversion Progress Bar -->
                    <div id="conv-progress-wrap" class="conv-progress-wrap hidden">
                        <div style="display:flex;justify-content:space-between;font-size:0.73rem;font-weight:700;">
                            <span id="conv-progress-text">Converting images...</span>
                            <span id="conv-progress-pct">0%</span>
                        </div>
                        <div class="glass-progress-track">
                            <div id="conv-progress-bar" class="glass-progress-fill" style="width:0%;"></div>
                        </div>
                    </div>

                    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center;">
                        <button class="btn-primary bouncy-press" id="btn-conv-run-all" style="flex:1;">
                            ⚡ Convert All to <span id="btn-conv-target-lbl">JPG</span>
                        </button>
                        <button class="btn-secondary bouncy-press hidden" id="btn-conv-download-all">
                            ⬇ Download All
                        </button>
                    </div>
                </div>

                <!-- 2. Queue & Converted Results -->
                <div class="conv-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <h4 style="font-size:0.92rem;">Conversion Queue (<span id="conv-queue-count">0</span>)</h4>
                        <span style="font-size:0.71rem;color:var(--text-muted);">Tap thumbnail to preview</span>
                    </div>
                    <div id="conv-queue-list" class="conv-queue-list">
                        <p style="font-size:0.78rem;color:var(--text-muted);margin:4px 0;">No images added yet. Tap "+ From Gallery" or "+ Device Files" above.</p>
                    </div>
                </div>
            </div>

            <!-- In-App Pixora Gallery Picker Drawer -->
            <div id="conv-gallery-drawer" class="modal-overlay hidden">
                <div class="modal-dialog modal-large glass-panel-4d">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                        <div>
                            <h3>Pick Photos from Gallery</h3>
                            <p style="margin:0;">Tap photos to add them to the Image Converter</p>
                        </div>
                        <button class="btn-primary btn-sm bouncy-press" id="btn-close-conv-drawer">Done</button>
                    </div>
                    <div id="conv-gallery-drawer-grid" class="photo-grid" style="max-height:55dvh;overflow-y:auto;"></div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindConverterEvents();
    }

    async function open(preselectExt = null, initialMediaItems = null) {
        injectConverterUI();
        const modal = document.getElementById('pixora-converter-modal');
        if (modal) modal.classList.remove('hidden');

        if (preselectExt) {
            setTargetFormat(preselectExt);
        }

        if (Array.isArray(initialMediaItems) && initialMediaItems.length > 0) {
            for (const item of initialMediaItems) {
                await addUrlToQueue(item.fullUrl || item.thumbUrl || item.uri, item.name, item.sizeBytes);
            }
            renderQueue();
        } else if (queue.length === 0 && window.PixoraMediaBridge) {
            // Auto-preload the newest gallery photo so the user can test immediately
            const list = await window.PixoraMediaBridge.scanDeviceMedia(false);
            const firstImg = list.find(m => m.type === 'image');
            if (firstImg) {
                await addUrlToQueue(firstImg.fullUrl || firstImg.thumbUrl, firstImg.name, firstImg.sizeBytes);
                renderQueue();
            }
        }
    }

    function close() {
        document.getElementById('pixora-converter-modal')?.classList.add('hidden');
        document.getElementById('conv-gallery-drawer')?.classList.add('hidden');
    }

    function isOpen() {
        const modal = document.getElementById('pixora-converter-modal');
        return Boolean(modal && !modal.classList.contains('hidden'));
    }

    function setTargetFormat(ext) {
        const clean = String(ext).toLowerCase().replace('.', '');
        if (!['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(clean)) return;
        targetExt = clean;

        document.querySelectorAll('#conv-format-pills .conv-fmt-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-ext') === targetExt);
        });
        const lbl = document.getElementById('btn-conv-target-lbl');
        if (lbl) lbl.textContent = targetExt.toUpperCase();

        const qSlider = document.getElementById('conv-quality-slider');
        const qLabel = document.getElementById('conv-quality-label');
        if (targetExt === 'png' || targetExt === 'bmp') {
            if (qLabel) qLabel.textContent = 'Lossless';
            if (qSlider) qSlider.disabled = true;
        } else {
            if (qSlider) qSlider.disabled = false;
            if (qLabel) qLabel.textContent = `${Math.round(quality * 100)}%`;
        }
    }

    async function addUrlToQueue(url, fileName = 'Image.jpg', sizeBytes = 0) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                const w = img.naturalWidth || img.width || 1200;
                const h = img.naturalHeight || img.height || 900;
                queue.push({
                    id: 'conv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    name: fileName,
                    srcUrl: url,
                    origBytes: sizeBytes || Math.round(w * h * 0.4),
                    origW: w,
                    origH: h,
                    convertedBlob: null,
                    convertedUrl: null,
                    outName: null,
                    outW: w,
                    outH: h
                });
                resolve(true);
            };
            img.onerror = () => resolve(false);
            img.src = url;
        });
    }

    function renderQueue() {
        const listEl = document.getElementById('conv-queue-list');
        const countEl = document.getElementById('conv-queue-count');
        const btnDlAll = document.getElementById('btn-conv-download-all');

        if (countEl) countEl.textContent = String(queue.length);
        if (!listEl) return;

        if (queue.length === 0) {
            listEl.innerHTML = '<p style="font-size:0.78rem;color:var(--text-muted);margin:4px 0;">No images added yet. Tap "+ From Gallery" or "+ Device Files" above.</p>';
            btnDlAll?.classList.add('hidden');
            return;
        }

        const hasConverted = queue.some(i => Boolean(i.convertedBlob));
        btnDlAll?.classList.toggle('hidden', !hasConverted);

        listEl.innerHTML = '';
        queue.forEach((item, idx) => {
            const row = document.createElement('div');
            row.className = 'conv-item-row';

            const origSizeStr = formatBytes(item.origBytes);
            let statusHtml = `<span>Original: ${item.origW}×${item.origH} px • ${origSizeStr}</span>`;
            if (item.convertedBlob) {
                const newSizeStr = formatBytes(item.convertedBlob.size);
                statusHtml = `<span style="color:var(--secondary);font-weight:700;">✓ Converted: ${item.outName} (${item.outW}×${item.outH} • ${newSizeStr})</span>`;
            }

            row.innerHTML = `
                <div class="conv-item-left">
                    <img src="${item.convertedUrl || item.srcUrl}" class="conv-thumb" alt="${item.name}" title="Tap to preview">
                    <div class="conv-meta">
                        <strong>${item.name}</strong>
                        ${statusHtml}
                    </div>
                </div>
                <div class="conv-item-actions">
                    ${item.convertedBlob
                        ? `<button class="btn-primary btn-sm bouncy-press" data-act="dl">⬇ Save</button>`
                        : `<button class="btn-secondary btn-sm bouncy-press" data-act="single">Convert</button>`
                    }
                    <button class="icon-btn-sm bouncy-press" data-act="remove" title="Remove">&times;</button>
                </div>
            `;

            row.querySelector('.conv-thumb').addEventListener('click', () => {
                if (window.PixoraViewer) {
                    window.PixoraViewer.openViewer([{
                        id: item.id,
                        uri: item.convertedUrl || item.srcUrl,
                        name: item.outName || item.name,
                        folder: 'Image Converter',
                        type: 'image',
                        width: item.outW,
                        height: item.outH,
                        sizeBytes: item.convertedBlob ? item.convertedBlob.size : item.origBytes,
                        fullUrl: item.convertedUrl || item.srcUrl,
                        thumbUrl: item.convertedUrl || item.srcUrl
                    }], 0);
                }
            });

            row.querySelector('[data-act="single"]')?.addEventListener('click', async () => {
                await convertSingleItem(item);
                renderQueue();
                window.showToast?.(`Converted to ${item.outName}`);
            });

            row.querySelector('[data-act="dl"]')?.addEventListener('click', () => {
                downloadConvertedItem(item);
            });

            row.querySelector('[data-act="remove"]')?.addEventListener('click', () => {
                if (item.convertedUrl) URL.revokeObjectURL(item.convertedUrl);
                queue.splice(idx, 1);
                renderQueue();
            });

            listEl.appendChild(row);
        });
    }

    async function convertSingleItem(item) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                const outW = Math.max(16, Math.round((img.naturalWidth || img.width) * scaleFactor));
                const outH = Math.max(16, Math.round((img.naturalHeight || img.height) * scaleFactor));

                const canvas = document.createElement('canvas');
                canvas.width = outW;
                canvas.height = outH;
                const ctx = canvas.getContext('2d');

                // Fill white background for non-alpha formats (JPG, JPEG, BMP)
                if (targetExt === 'jpg' || targetExt === 'jpeg' || targetExt === 'bmp') {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, outW, outH);
                }
                ctx.drawImage(img, 0, 0, outW, outH);

                const baseName = item.name.replace(/\.[^/.]+$/, '');
                const outName = `${baseName}_Pixora.${targetExt}`;

                if (targetExt === 'bmp') {
                    const imgData = ctx.getImageData(0, 0, outW, outH);
                    const bmpBlob = encodeRgbaToBmpBlob(imgData.data, outW, outH);
                    if (item.convertedUrl) URL.revokeObjectURL(item.convertedUrl);
                    item.convertedBlob = bmpBlob;
                    item.convertedUrl = URL.createObjectURL(bmpBlob);
                    item.outName = outName;
                    item.outW = outW;
                    item.outH = outH;
                    resolve(true);
                    return;
                }

                const mimeMap = {
                    jpg: 'image/jpeg',
                    jpeg: 'image/jpeg',
                    png: 'image/png',
                    webp: 'image/webp'
                };
                const mime = mimeMap[targetExt] || 'image/jpeg';

                canvas.toBlob((blob) => {
                    if (blob) {
                        if (item.convertedUrl) URL.revokeObjectURL(item.convertedUrl);
                        item.convertedBlob = blob;
                        item.convertedUrl = URL.createObjectURL(blob);
                        item.outName = outName;
                        item.outW = outW;
                        item.outH = outH;
                    }
                    resolve(true);
                }, mime, quality);
            };
            img.onerror = () => resolve(false);
            img.src = item.srcUrl;
        });
    }

    // Real 24-bit Uncompressed Binary BMP Encoder
    function encodeRgbaToBmpBlob(rgba, width, height) {
        const rowSize = Math.floor((24 * width + 31) / 32) * 4;
        const pixelArraySize = rowSize * height;
        const fileSize = 54 + pixelArraySize;
        const buffer = new ArrayBuffer(fileSize);
        const view = new DataView(buffer);

        // BITMAPFILEHEADER (14 bytes)
        view.setUint8(0, 0x42); // 'B'
        view.setUint8(1, 0x4D); // 'M'
        view.setUint32(2, fileSize, true);
        view.setUint32(10, 54, true);

        // BITMAPINFOHEADER (40 bytes)
        view.setUint32(14, 40, true);
        view.setInt32(18, width, true);
        view.setInt32(22, -height, true); // Top-down DIB
        view.setUint16(26, 1, true);
        view.setUint16(28, 24, true);
        view.setUint32(34, pixelArraySize, true);

        const bytes = new Uint8Array(buffer);
        let pos = 54;
        const pad = rowSize - width * 3;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                bytes[pos++] = rgba[i + 2]; // Blue
                bytes[pos++] = rgba[i + 1]; // Green
                bytes[pos++] = rgba[i];     // Red
            }
            pos += pad;
        }
        return new Blob([buffer], { type: 'image/bmp' });
    }

    async function convertAllInQueue() {
        if (queue.length === 0) {
            window.showToast?.('Please select at least 1 image first');
            return;
        }

        const progWrap = document.getElementById('conv-progress-wrap');
        const progBar = document.getElementById('conv-progress-bar');
        const progPct = document.getElementById('conv-progress-pct');
        const progText = document.getElementById('conv-progress-text');

        progWrap?.classList.remove('hidden');

        for (let i = 0; i < queue.length; i++) {
            const pct = Math.round(((i + 0.5) / queue.length) * 100);
            if (progBar) progBar.style.width = `${pct}%`;
            if (progPct) progPct.textContent = `${pct}%`;
            if (progText) progText.textContent = `Converting ${i + 1} of ${queue.length} to ${targetExt.toUpperCase()}...`;

            await convertSingleItem(queue[i]);
        }

        if (progBar) progBar.style.width = '100%';
        if (progPct) progPct.textContent = '100%';
        if (progText) progText.textContent = `Converted ${queue.length} image(s) to ${targetExt.toUpperCase()}!`;

        renderQueue();
        window.showToast?.(`Converted ${queue.length} image(s) to .${targetExt.toUpperCase()}`);
    }

    function downloadConvertedItem(item) {
        if (!item.convertedBlob || !item.convertedUrl) return;
        const a = document.createElement('a');
        a.href = item.convertedUrl;
        a.download = item.outName || `Pixora_Converted.${targetExt}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.showToast?.(`Saved ${item.outName}`);
    }

    async function openGalleryPicker() {
        const drawer = document.getElementById('conv-gallery-drawer');
        const grid = document.getElementById('conv-gallery-drawer-grid');
        if (!drawer || !grid) return;

        drawer.classList.remove('hidden');
        grid.innerHTML = '<p style="grid-column:1/-1;padding:12px;">Loading gallery photos...</p>';

        let items = [];
        if (window.PixoraMediaBridge) {
            const all = await window.PixoraMediaBridge.scanDeviceMedia(false);
            items = all.filter(m => m.type === 'image');
        }

        if (items.length === 0) {
            grid.innerHTML = '<p style="grid-column:1/-1;padding:12px;">No photos found. Use "+ Device Files" instead.</p>';
            return;
        }

        grid.innerHTML = '';
        items.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'media-tile';
            tile.innerHTML = `<img src="${item.thumbUrl}" alt="${item.name}" loading="lazy">`;
            tile.addEventListener('click', async () => {
                await addUrlToQueue(item.fullUrl || item.thumbUrl, item.name, item.sizeBytes);
                renderQueue();
                window.showToast?.(`Added "${item.name}"`);
            });
            grid.appendChild(tile);
        });
    }

    function bindConverterEvents() {
        document.getElementById('btn-close-converter')?.addEventListener('click', close);

        document.querySelectorAll('#conv-format-pills .conv-fmt-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                setTargetFormat(btn.getAttribute('data-ext'));
            });
        });

        document.getElementById('conv-quality-slider')?.addEventListener('input', (e) => {
            const val = Number(e.target.value);
            quality = val / 100;
            const lbl = document.getElementById('conv-quality-label');
            if (lbl) lbl.textContent = `${val}%`;
        });

        document.getElementById('conv-scale-select')?.addEventListener('change', (e) => {
            scaleFactor = parseFloat(e.target.value) || 1.0;
        });

        document.getElementById('btn-conv-pick-gallery')?.addEventListener('click', openGalleryPicker);
        document.getElementById('btn-close-conv-drawer')?.addEventListener('click', () => {
            document.getElementById('conv-gallery-drawer')?.classList.add('hidden');
        });

        document.getElementById('btn-conv-pick-device')?.addEventListener('click', () => {
            const inp = document.getElementById('conv-file-input');
            if (inp) { inp.value = ''; inp.click(); }
        });

        document.getElementById('conv-file-input')?.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files || []);
            for (const f of files) {
                if (!f.type.startsWith('image/')) continue;
                const u = URL.createObjectURL(f);
                await addUrlToQueue(u, f.name, f.size);
            }
            renderQueue();
            if (files.length > 0) window.showToast?.(`Added ${files.length} file(s)`);
        });

        document.getElementById('btn-conv-clear')?.addEventListener('click', () => {
            queue.forEach(i => { if (i.convertedUrl) URL.revokeObjectURL(i.convertedUrl); });
            queue = [];
            document.getElementById('conv-progress-wrap')?.classList.add('hidden');
            renderQueue();
        });

        document.getElementById('btn-conv-run-all')?.addEventListener('click', convertAllInQueue);

        document.getElementById('btn-conv-download-all')?.addEventListener('click', () => {
            const ready = queue.filter(i => Boolean(i.convertedBlob));
            ready.forEach((item, idx) => {
                setTimeout(() => downloadConvertedItem(item), idx * 240);
            });
        });
    }

    function formatBytes(bytes) {
        if (!bytes) return '0 KB';
        const kb = bytes / 1024;
        if (kb < 1024) return `${kb.toFixed(1)} KB`;
        return `${(kb / 1024).toFixed(2)} MB`;
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectConverterUI();
        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="image-converter"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                open();
            }
        }, true);
    });

    const api = { open, close, isOpen, setTargetFormat };
    window.PixoraConverter = api;
    return api;
})();
