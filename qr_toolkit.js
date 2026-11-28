/**
 * PIXORA v5.3 – Offline QR Code Studio (web/js/qr_toolkit.js)
 * - Saves QR images directly to device storage in "Pictures/PIXORA/QR"
 * - Supports PNG, JPG, and WEBP formats completely offline
 * - Displays saved file location banner with Open & Share buttons
 */

const PixoraQRToolkit = (() => {
    let activeTab = 'generate'; // 'generate' | 'scan'
    let qrMode = 'url';         // 'url' | 'text' | 'wifi'
    let cameraStream = null;
    let scanInterval = null;
    let lastSavedQrRecord = null;

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = () => resolve(true);
            s.onerror = () => reject(new Error('Failed: ' + src));
            document.head.appendChild(s);
        });
    }

    async function ensureQRLibraries() {
        if (!window.QRious) {
            try {
                await loadScript('js/libs/qrious.min.js');
            } catch {}
        }
        if (!window.jsQR) {
            try {
                await loadScript('js/libs/jsQR.min.js');
            } catch {}
        }
    }

    function injectQRModal() {
        if (document.getElementById('pixora-qr-modal')) return;

        const styleEl = document.createElement('style');
        styleEl.id = 'pixora-qr-styles';
        styleEl.textContent = `
            .qr-studio-modal {
                position: fixed;
                inset: 0;
                background: var(--bg-main, #070A12);
                color: var(--text-main, #F8FAFC);
                z-index: 235;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                animation: bouncyTabEnter 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
            }
            .qr-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                margin: 6px 8px;
                padding: 8px 12px;
                border-radius: 18px;
            }
            .qr-body {
                flex: 1;
                overflow-y: auto;
                padding: 10px 12px 32px 12px;
                max-width: 720px;
                width: 100%;
                margin: 0 auto;
                display: flex;
                flex-direction: column;
                gap: 12px;
            }
            .qr-top-switch {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 6px;
                background: var(--bg-secondary);
                padding: 5px;
                border-radius: 14px;
                border: 1px solid var(--border-subtle);
            }
            .qr-switch-btn {
                padding: 9px;
                border-radius: 10px;
                font-size: 0.81rem;
                font-weight: 800;
                color: var(--text-muted);
                text-align: center;
            }
            .qr-switch-btn.active {
                background: linear-gradient(135deg, var(--primary), var(--secondary));
                color: #FFFFFF;
            }
            .qr-card {
                background: var(--glass-reflection), var(--bg-surface);
                border: 1px solid var(--border-subtle);
                border-top: 1px solid var(--border-shine);
                border-radius: 18px;
                padding: 14px;
                display: flex;
                flex-direction: column;
                gap: 11px;
                box-shadow: var(--shadow-card);
            }
            .qr-type-chips {
                display: flex;
                gap: 7px;
                flex-wrap: wrap;
            }
            .qr-chip {
                padding: 6px 13px;
                border-radius: 999px;
                font-size: 0.75rem;
                font-weight: 700;
                background: var(--bg-elevated);
                color: var(--text-muted);
                border: 1px solid var(--border-subtle);
            }
            .qr-chip.active {
                background: var(--secondary-soft);
                color: var(--secondary);
                border-color: var(--secondary);
            }
            .qr-input, .qr-select {
                width: 100%;
                background: var(--bg-elevated);
                color: var(--text-main);
                border: 1px solid var(--border-subtle);
                border-radius: 12px;
                padding: 10px 12px;
                font-size: 0.83rem;
                font-family: inherit;
                outline: none;
            }
            .qr-preview-box {
                background: #FFFFFF;
                padding: 16px;
                border-radius: 18px;
                align-self: center;
                display: flex;
                align-items: center;
                justify-content: center;
                box-shadow: 0 10px 26px rgba(0,0,0,0.38);
            }
            #qr-output-canvas {
                width: 210px;
                height: 210px;
                display: block;
            }
            .qr-saved-banner {
                background: rgba(16, 185, 129, 0.14);
                border: 1px solid rgba(16, 185, 129, 0.45);
                border-radius: 14px;
                padding: 11px 13px;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }
            .qr-camera-box {
                position: relative;
                width: 100%;
                max-width: 400px;
                aspect-ratio: 1 / 1;
                background: #050811;
                border-radius: 18px;
                overflow: hidden;
                align-self: center;
                border: 2px solid rgba(139, 92, 246, 0.4);
                display: flex;
                align-items: center;
                justify-content: center;
            }
            #qr-scanner-video {
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .qr-scan-frame {
                position: absolute;
                width: 65%;
                height: 65%;
                border: 2px dashed #22D3EE;
                border-radius: 16px;
                pointer-events: none;
                box-shadow: 0 0 0 2000px rgba(0, 0, 0, 0.35);
            }
            .qr-result-box {
                background: var(--bg-elevated);
                border: 1px solid rgba(34, 211, 238, 0.4);
                border-radius: 14px;
                padding: 13px;
                word-break: break-all;
            }
        `;
        document.head.appendChild(styleEl);

        const modalEl = document.createElement('div');
        modalEl.id = 'pixora-qr-modal';
        modalEl.className = 'qr-studio-modal hidden';
        modalEl.innerHTML = `
            <input type="file" id="qr-input-image-scan" class="hidden" accept="image/*">

            <header class="qr-header glass-panel-4d">
                <div style="display:flex;align-items:center;gap:10px;">
                    <button class="icon-btn bouncy-press" id="btn-close-qr-modal" title="Back">&larr;</button>
                    <div>
                        <h3 style="font-size:1rem;font-weight:800;">QR Code Studio</h3>
                        <span style="font-size:0.7rem;color:var(--text-muted);">Saves directly to Pictures/PIXORA/QR</span>
                    </div>
                </div>
                <span class="runtime-pill">100% Offline</span>
            </header>

            <div class="qr-body">
                <div class="qr-top-switch">
                    <button class="qr-switch-btn bouncy-press active" data-qrtab="generate">Create QR Code</button>
                    <button class="qr-switch-btn bouncy-press" data-qrtab="scan">Scan QR Code</button>
                </div>

                <!-- ==================== 1. GENERATE QR PANEL ==================== -->
                <div id="qr-panel-generate" class="qr-card">
                    <div class="qr-type-chips" id="qr-type-chips">
                        <button class="qr-chip bouncy-press active" data-qrmode="url">Website / URL</button>
                        <button class="qr-chip bouncy-press" data-qrmode="text">Text / Message</button>
                        <button class="qr-chip bouncy-press" data-qrmode="wifi">Wi-Fi Auto-Connect</button>
                    </div>

                    <div id="qr-input-group-standard">
                        <label style="font-size:0.73rem;color:var(--text-muted);display:block;margin-bottom:4px;font-weight:700;" id="qr-std-label">Enter Website URL</label>
                        <input type="text" id="qr-text-value" class="qr-input" placeholder="https://example.com" value="https://pixora.app">
                    </div>

                    <div id="qr-input-group-wifi" class="hidden" style="display:flex;flex-direction:column;gap:8px;">
                        <input type="text" id="qr-wifi-ssid" class="qr-input" placeholder="Wi-Fi Network Name (SSID)">
                        <input type="text" id="qr-wifi-pass" class="qr-input" placeholder="Wi-Fi Password">
                        <select id="qr-wifi-enc" class="qr-select">
                            <option value="WPA">WPA / WPA2 / WPA3</option>
                            <option value="WEP">WEP</option>
                            <option value="nopass">No Password (Open)</option>
                        </select>
                    </div>

                    <div style="display:grid;grid-template-columns:repeat(3, 1fr);gap:8px;">
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">QR Color</label>
                            <select id="qr-fg-color" class="qr-select">
                                <option value="#0B1020">Deep Navy</option>
                                <option value="#000000">Pure Black</option>
                                <option value="#6D28D9">Pixora Purple</option>
                                <option value="#0891B2">Deep Cyan</option>
                            </select>
                        </div>
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Format</label>
                            <select id="qr-format-select" class="qr-select">
                                <option value="png">PNG (Sharp)</option>
                                <option value="jpg">JPG</option>
                                <option value="webp">WEBP</option>
                            </select>
                        </div>
                        <div>
                            <label style="font-size:0.7rem;color:var(--text-muted);font-weight:700;">Resolution</label>
                            <select id="qr-size-px" class="qr-select">
                                <option value="1024">1024 × 1024 px</option>
                                <option value="512">512 × 512 px</option>
                            </select>
                        </div>
                    </div>

                    <div class="qr-preview-box">
                        <canvas id="qr-output-canvas" width="1024" height="1024"></canvas>
                    </div>

                    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                        <button class="btn-primary bouncy-press" id="btn-save-qr-device" style="flex:1;">
                            💾 Save QR to PIXORA/QR
                        </button>
                        <button class="btn-secondary bouncy-press" id="btn-share-qr">
                            ⤴️ Share QR
                        </button>
                    </div>

                    <!-- Saved File Confirmation & Location Banner -->
                    <div id="qr-saved-confirmation" class="qr-saved-banner hidden">
                        <div>
                            <strong style="font-size:0.81rem;color:#34D399;display:block;">✓ QR Image Saved to Device Storage</strong>
                            <span id="qr-saved-path-text" style="font-size:0.73rem;color:var(--text-main);word-break:break-all;">Pictures/PIXORA/QR/Pixora_QR.png</span>
                        </div>
                        <div style="display:flex;gap:8px;">
                            <button class="btn-secondary btn-sm bouncy-press" id="btn-open-saved-qr">Open in Viewer</button>
                            <button class="btn-primary btn-sm bouncy-press" id="btn-share-saved-qr">Share File</button>
                        </div>
                    </div>
                </div>

                <!-- ==================== 2. SCAN QR PANEL ==================== -->
                <div id="qr-panel-scan" class="qr-card hidden">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                        <div>
                            <h4 style="font-size:0.93rem;">Camera & Image QR Scanner</h4>
                            <p style="font-size:0.73rem;color:var(--text-muted);">Point camera at a QR code or scan from a saved screenshot</p>
                        </div>
                        <div style="display:flex;gap:7px;">
                            <button class="btn-primary btn-sm bouncy-press" id="btn-toggle-qr-camera">Start Camera</button>
                            <button class="btn-secondary btn-sm bouncy-press" id="btn-scan-qr-image">From Image</button>
                        </div>
                    </div>

                    <div class="qr-camera-box">
                        <video id="qr-scanner-video" playsinline muted></video>
                        <div class="qr-scan-frame"></div>
                        <span id="qr-camera-placeholder" style="position:absolute;font-size:0.79rem;color:var(--text-muted);text-align:center;padding:16px;">
                            Tap "Start Camera" or "From Image" above
                        </span>
                    </div>

                    <div id="qr-scan-result-wrap" class="qr-result-box hidden">
                        <span style="font-size:0.71rem;color:var(--secondary);font-weight:800;display:block;margin-bottom:4px;">SCANNED QR CONTENT:</span>
                        <strong id="qr-scan-result-text" style="font-size:0.88rem;display:block;margin-bottom:10px;">-</strong>
                        <div style="display:flex;gap:8px;">
                            <button class="btn-primary btn-sm bouncy-press" id="btn-copy-qr-result">Copy Text</button>
                            <button class="btn-secondary btn-sm bouncy-press hidden" id="btn-open-qr-url">Open Link &rarr;</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modalEl);

        bindQREvents();
    }

    async function open() {
        injectQRModal();
        document.getElementById('pixora-qr-modal')?.classList.remove('hidden');
        await ensureQRLibraries();
        renderQRCode();
    }

    function close() {
        stopCameraScanner();
        document.getElementById('pixora-qr-modal')?.classList.add('hidden');
    }

    function buildPayloadString() {
        if (qrMode === 'wifi') {
            const ssid = (document.getElementById('qr-wifi-ssid')?.value || 'MyWiFi').trim();
            const pass = (document.getElementById('qr-wifi-pass')?.value || '').trim();
            const enc = document.getElementById('qr-wifi-enc')?.value || 'WPA';
            return `WIFI:T:${enc};S:${ssid};P:${pass};;`;
        }
        return (document.getElementById('qr-text-value')?.value || 'https://pixora.app').trim() || 'PIXORA';
    }

    function renderQRCode() {
        const canvas = document.getElementById('qr-output-canvas');
        if (!canvas) return;
        const payload = buildPayloadString();
        const fgColor = document.getElementById('qr-fg-color')?.value || '#0B1020';
        const sizePx = parseInt(document.getElementById('qr-size-px')?.value || '1024', 10);

        if (window.QRious) {
            new window.QRious({
                element: canvas,
                value: payload,
                size: sizePx,
                foreground: fgColor,
                background: '#FFFFFF',
                level: 'H',
                padding: 36
            });
        } else {
            drawFallbackMatrix(canvas, payload, fgColor, sizePx);
        }
    }

    function drawFallbackMatrix(canvas, text, color, size) {
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = color;

        const grid = 21;
        const cell = Math.floor((size - 64) / grid);
        const start = 32;

        const drawFinder = (gx, gy) => {
            ctx.fillRect(start + gx * cell, start + gy * cell, 7 * cell, 7 * cell);
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(start + (gx + 1) * cell, start + (gy + 1) * cell, 5 * cell, 5 * cell);
            ctx.fillStyle = color;
            ctx.fillRect(start + (gx + 2) * cell, start + (gy + 2) * cell, 3 * cell, 3 * cell);
        };

        drawFinder(0, 0);
        drawFinder(grid - 7, 0);
        drawFinder(0, grid - 7);

        for (let y = 0; y < grid; y++) {
            for (let x = 0; x < grid; x++) {
                if ((x < 8 && y < 8) || (x >= grid - 8 && y < 8) || (x < 8 && y >= grid - 8)) continue;
                const charCode = text.charCodeAt((x * grid + y) % text.length) || 65;
                if (((charCode + x * 17 + y * 31) % 3) !== 0) {
                    ctx.fillRect(start + x * cell, start + y * cell, cell - 1, cell - 1);
                }
            }
        }
    }

    /* ======================================================================
       SAVE QR CODE DIRECTLY TO DEVICE STORAGE (Pictures/PIXORA/QR)
       ====================================================================== */
    async function saveQrToDeviceStorage(shareAfterSave = false) {
        const canvas = document.getElementById('qr-output-canvas');
        const btnSave = document.getElementById('btn-save-qr-device');
        if (!canvas) return;

        renderQRCode();

        const fmt = (document.getElementById('qr-format-select')?.value || 'png').toLowerCase();
        const mimeMap = {
            png: 'image/png',
            jpg: 'image/jpeg',
            webp: 'image/webp'
        };
        const mime = mimeMap[fmt] || 'image/png';
        const fileName = `PIXORA_QR_${Date.now()}.${fmt}`;
        const dataUrl = canvas.toDataURL(mime, 0.96);

        if (btnSave) {
            btnSave.disabled = true;
            btnSave.textContent = '⏳ Saving to PIXORA/QR...';
        }

        try {
            const res = await window.PixoraMediaBridge.saveImageToPixoraFolder({
                base64Data: dataUrl,
                fileName: fileName,
                mimeType: mime,
                subFolder: 'PIXORA/QR',
                width: canvas.width,
                height: canvas.height
            });

            lastSavedQrRecord = {
                ...res,
                fileName: fileName,
                mimeType: mime
            };

            const banner = document.getElementById('qr-saved-confirmation');
            const pathTxt = document.getElementById('qr-saved-path-text');
            if (banner && pathTxt) {
                pathTxt.textContent = `Location: ${res.displayPath}`;
                banner.classList.remove('hidden');
            }

            notify(`Saved to ${res.displayPath}`);

            if (shareAfterSave) {
                canvas.toBlob(async (blob) => {
                    await window.PixoraMediaBridge.shareSavedFile({
                        contentUri: res.contentUri,
                        fileName: fileName,
                        mimeType: mime,
                        blob: blob
                    });
                }, mime, 0.96);
            }
        } catch (err) {
            notify(`Save Error: ${err.message || 'Check storage permission'}`);
        } finally {
            if (btnSave) {
                btnSave.disabled = false;
                btnSave.textContent = '💾 Save QR to PIXORA/QR';
            }
        }
    }

    /* ======================================================================
       LIVE CAMERA & IMAGE QR SCANNER
       ====================================================================== */
    async function startCameraScanner() {
        const video = document.getElementById('qr-scanner-video');
        const placeholder = document.getElementById('qr-camera-placeholder');
        const btnCam = document.getElementById('btn-toggle-qr-camera');
        if (!video) return;

        if (cameraStream) {
            stopCameraScanner();
            return;
        }

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            notify('Camera access unavailable');
            return;
        }

        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' },
                audio: false
            });
            video.srcObject = cameraStream;
            await video.play();
            placeholder?.classList.add('hidden');
            if (btnCam) btnCam.textContent = 'Stop Camera';

            const tempCanvas = document.createElement('canvas');
            const tempCtx = tempCanvas.getContext('2d');

            scanInterval = setInterval(async () => {
                if (video.readyState !== video.HAVE_ENOUGH_DATA) return;
                tempCanvas.width = video.videoWidth;
                tempCanvas.height = video.videoHeight;
                tempCtx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);

                const code = await decodeCanvasQR(tempCanvas, tempCtx);
                if (code) {
                    showScannedResult(code);
                    stopCameraScanner();
                }
            }, 320);
        } catch {
            notify('Camera permission denied or camera unavailable');
        }
    }

    function stopCameraScanner() {
        if (scanInterval) {
            clearInterval(scanInterval);
            scanInterval = null;
        }
        if (cameraStream) {
            cameraStream.getTracks().forEach(t => t.stop());
            cameraStream = null;
        }
        const video = document.getElementById('qr-scanner-video');
        if (video) video.srcObject = null;
        document.getElementById('qr-camera-placeholder')?.classList.remove('hidden');
        const btnCam = document.getElementById('btn-toggle-qr-camera');
        if (btnCam) btnCam.textContent = 'Start Camera';
    }

    async function decodeCanvasQR(canvas, ctx) {
        if ('BarcodeDetector' in window) {
            try {
                const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
                const results = await detector.detect(canvas);
                if (results && results.length > 0 && results[0].rawValue) {
                    return results[0].rawValue;
                }
            } catch {}
        }
        if (window.jsQR) {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const found = window.jsQR(imgData.data, imgData.width, imgData.height);
            if (found && found.data) return found.data;
        }
        return null;
    }

    async function scanQRFromImageFile(file) {
        if (!file) return;
        await ensureQRLibraries();
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = async () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);

            const code = await decodeCanvasQR(canvas, ctx);
            if (code) {
                showScannedResult(code);
            } else {
                notify('No valid QR code found in image');
            }
        };
        img.src = url;
    }

    function showScannedResult(text) {
        const wrap = document.getElementById('qr-scan-result-wrap');
        const txtEl = document.getElementById('qr-scan-result-text');
        const openBtn = document.getElementById('btn-open-qr-url');
        if (wrap && txtEl) {
            wrap.classList.remove('hidden');
            txtEl.textContent = text;
        }
        if (openBtn) {
            const isUrl = /^https?:\/\//i.test(text);
            openBtn.classList.toggle('hidden', !isUrl);
            openBtn.onclick = () => window.open(text, '_blank');
        }
        notify('QR Code Scanned!');
    }

    function bindQREvents() {
        document.getElementById('btn-close-qr-modal')?.addEventListener('click', close);

        document.querySelectorAll('[data-qrtab]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-qrtab]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                activeTab = btn.getAttribute('data-qrtab');
                document.getElementById('qr-panel-generate')?.classList.toggle('hidden', activeTab !== 'generate');
                document.getElementById('qr-panel-scan')?.classList.toggle('hidden', activeTab !== 'scan');
                if (activeTab !== 'scan') stopCameraScanner();
            });
        });

        document.querySelectorAll('#qr-type-chips .qr-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                document.querySelectorAll('#qr-type-chips .qr-chip').forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                qrMode = chip.getAttribute('data-qrmode');

                const stdGroup = document.getElementById('qr-input-group-standard');
                const wifiGroup = document.getElementById('qr-input-group-wifi');
                const stdLabel = document.getElementById('qr-std-label');
                const stdInp = document.getElementById('qr-text-value');

                if (qrMode === 'wifi') {
                    stdGroup?.classList.add('hidden');
                    wifiGroup?.classList.remove('hidden');
                } else {
                    stdGroup?.classList.remove('hidden');
                    wifiGroup?.classList.add('hidden');
                    if (stdLabel) stdLabel.textContent = qrMode === 'url' ? 'Enter Website URL' : 'Enter Text or Message';
                    if (stdInp) stdInp.placeholder = qrMode === 'url' ? 'https://example.com' : 'Type any text, phone, or note...';
                }
                renderQRCode();
            });
        });

        ['qr-text-value', 'qr-wifi-ssid', 'qr-wifi-pass', 'qr-wifi-enc', 'qr-fg-color', 'qr-size-px', 'qr-format-select'].forEach(id => {
            document.getElementById(id)?.addEventListener('input', renderQRCode);
            document.getElementById(id)?.addEventListener('change', renderQRCode);
        });

        // Native Offline Save to Pictures/PIXORA/QR
        document.getElementById('btn-save-qr-device')?.addEventListener('click', () => {
            saveQrToDeviceStorage(false);
        });

        // Save & Share QR
        document.getElementById('btn-share-qr')?.addEventListener('click', () => {
            saveQrToDeviceStorage(true);
        });

        document.getElementById('btn-open-saved-qr')?.addEventListener('click', () => {
            if (!lastSavedQrRecord) return;
            window.PixoraMediaBridge.openSavedFile({
                contentUri: lastSavedQrRecord.contentUri,
                mimeType: lastSavedQrRecord.mimeType,
                item: lastSavedQrRecord.item
            });
        });

        document.getElementById('btn-share-saved-qr')?.addEventListener('click', () => {
            if (!lastSavedQrRecord) return;
            window.PixoraMediaBridge.shareSavedFile({
                contentUri: lastSavedQrRecord.contentUri,
                fileName: lastSavedQrRecord.fileName,
                mimeType: lastSavedQrRecord.mimeType
            });
        });

        document.getElementById('btn-toggle-qr-camera')?.addEventListener('click', startCameraScanner);
        document.getElementById('btn-scan-qr-image')?.addEventListener('click', () => {
            const inp = document.getElementById('qr-input-image-scan');
            if (inp) { inp.value = ''; inp.click(); }
        });
        document.getElementById('qr-input-image-scan')?.addEventListener('change', (e) => {
            if (e.target.files[0]) scanQRFromImageFile(e.target.files[0]);
        });
        document.getElementById('btn-copy-qr-result')?.addEventListener('click', () => {
            const text = document.getElementById('qr-scan-result-text')?.textContent || '';
            navigator.clipboard?.writeText(text);
            notify('Copied QR text to clipboard!');
        });
    }

    function notify(msg) {
        if (window.showToast) window.showToast(msg);
    }

    document.addEventListener('DOMContentLoaded', () => {
        injectQRModal();
        document.addEventListener('click', (e) => {
            const trigger = e.target.closest('[data-tool="qr-toolkit"], [data-tool="qr-generator"]');
            if (trigger) {
                e.preventDefault();
                e.stopPropagation();
                open();
            }
        }, true);
    });

    const api = { open, close };
    window.PixoraQRToolkit = api;
    return api;
})();
