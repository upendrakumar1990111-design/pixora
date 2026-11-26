/**
 * PIXORA - Phase 5: Image Converter Studio (web/js/converter.js)
 * 100% Client-Side Offline Image Format Conversion (JPG, PNG, WEBP, BMP, & PDF)
 */

(function () {
    'use strict';

    const ConverterState = {
        queue: [],     // { id, name, src, size, file }
        outputs: []    // { fileName, blob, url, originalSize, newSize, width, height }
    };

    // DOM Elements
    let modal,
        fileInput,
        queueList,
        queueBadge,
        formatSelect,
        scaleSelect,
        qualitySlider,
        qualityVal,
        qualityBox,
        btnRun,
        resultsSection,
        resultsList,
        galleryDrawer,
        galleryGrid;

    function initConverterStudio() {
        modal = document.getElementById('converter-studio-modal');
        if (!modal) return;

        fileInput = document.getElementById('conv-file-input');
        queueList = document.getElementById('conv-queue-list');
        queueBadge = document.getElementById('conv-queue-badge');
        formatSelect = document.getElementById('conv-target-format');
        scaleSelect = document.getElementById('conv-resize-scale');
        qualitySlider = document.getElementById('conv-quality-slider');
        qualityVal = document.getElementById('conv-quality-val');
        qualityBox = document.getElementById('conv-quality-box');
        btnRun = document.getElementById('btn-run-conversion');
        resultsSection = document.getElementById('conv-results-section');
        resultsList = document.getElementById('conv-results-list');
        galleryDrawer = document.getElementById('conv-gallery-drawer');
        galleryGrid = document.getElementById('conv-gallery-grid');

        // 1. Open Converter from Tools Tab tile
        document.querySelectorAll('[data-tool="image-converter"]').forEach(btn => {
            btn.addEventListener('click', () => openConverterStudio());
        });

        // 2. Open Converter from Fullscreen Viewer "Tools" button
        const viewerToolsBtn = document.getElementById('btn-viewer-open-tools');
        if (viewerToolsBtn) {
            viewerToolsBtn.addEventListener('click', () => {
                const currentImg = document.getElementById('viewer-image');
                const currentName = document.getElementById('viewer-file-name');
                if (currentImg && currentImg.src && !currentImg.classList.contains('hidden')) {
                    openConverterStudio();
                    addGalleryItemToQueue({
                        id: 'viewer_' + Date.now(),
                        name: currentName ? currentName.textContent : 'photo.jpg',
                        src: currentImg.src,
                        size: 0
                    });
                } else {
                    openConverterStudio();
                }
            });
        }

        // 3. Modal Controls
        document.getElementById('btn-close-converter')?.addEventListener('click', closeConverterStudio);
        document.getElementById('btn-converter-clear')?.addEventListener('click', resetConverter);

        // 4. Device File Browse
        document.getElementById('btn-conv-browse-device')?.addEventListener('click', () => {
            fileInput.click();
        });

        fileInput?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files.length) {
                addLocalFilesToQueue(e.target.files);
                fileInput.value = '';
            }
        });

        // 5. Gallery Picker Drawer
        document.getElementById('btn-conv-pick-gallery')?.addEventListener('click', toggleGalleryDrawer);
        document.getElementById('btn-close-conv-gallery')?.addEventListener('click', () => {
            galleryDrawer.classList.add('hidden');
        });

        // 6. Format & Quality Listeners
        formatSelect?.addEventListener('change', () => {
            const fmt = formatSelect.value;
            // PNG & BMP lossless hain, unpe quality slider hide karein
            if (fmt === 'image/png' || fmt === 'image/bmp') {
                qualityBox.classList.add('hidden');
            } else {
                qualityBox.classList.remove('hidden');
            }
        });

        qualitySlider?.addEventListener('input', () => {
            qualityVal.textContent = `${qualitySlider.value}%`;
        });

        // 7. Run Conversion & Download All
        btnRun?.addEventListener('click', runBatchConversion);
        document.getElementById('btn-download-all-converted')?.addEventListener('click', downloadAllOutputs);
    }

    function openConverterStudio() {
        modal.classList.remove('hidden');
        renderQueue();
    }

    function closeConverterStudio() {
        modal.classList.add('hidden');
        galleryDrawer.classList.add('hidden');
    }

    function resetConverter() {
        ConverterState.outputs.forEach(o => o.url && URL.revokeObjectURL(o.url));
        ConverterState.queue = [];
        ConverterState.outputs = [];
        resultsSection.classList.add('hidden');
        resultsList.innerHTML = '';
        renderQueue();
        notify('Converter queue cleared');
    }

    // Add files from PC / Android File Input
    function addLocalFilesToQueue(fileList) {
        Array.from(fileList).forEach(file => {
            if (!file.type.startsWith('image/')) return;
            const reader = new FileReader();
            reader.onload = (e) => {
                ConverterState.queue.push({
                    id: 'local_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
                    name: file.name,
                    src: e.target.result,
                    size: file.size
                });
                renderQueue();
            };
            reader.readAsDataURL(file);
        });
    }

    // Add item from Pixora Gallery
    async function addGalleryItemToQueue(item) {
        try {
            let size = item.size || 0;
            if (!size && item.src) {
                const resp = await fetch(item.src);
                const blob = await resp.blob();
                size = blob.size;
            }
            ConverterState.queue.push({
                id: 'gal_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                name: item.name || item.title || 'gallery_image.jpg',
                src: item.src || item.url,
                size: size
            });
            renderQueue();
            notify(`Added ${item.name || 'photo'} to converter`);
        } catch (err) {
            console.error('Failed to add gallery item:', err);
        }
    }

    // Toggle inline Pixora Gallery photo selector
    function toggleGalleryDrawer() {
        if (!galleryDrawer.classList.contains('hidden')) {
            galleryDrawer.classList.add('hidden');
            return;
        }

        // Discover loaded images from existing DOM or global media list
        const candidates = [];
        const seenSrc = new Set();

        document.querySelectorAll('#chronological-timeline img, #detail-album-grid img').forEach((img, idx) => {
            const src = img.getAttribute('src');
            if (src && !seenSrc.has(src)) {
                seenSrc.add(src);
                candidates.push({
                    name: img.getAttribute('alt') || `Photo_${idx + 1}.jpg`,
                    src: src
                });
            }
        });

        galleryDrawer.classList.remove('hidden');

        if (!candidates.length) {
            galleryGrid.innerHTML = `<div class="conv-empty-state">No gallery photos found in timeline. Use "+ Browse Device Files".</div>`;
            return;
        }

        galleryGrid.innerHTML = candidates.map((item, idx) => `
            <div class="conv-gallery-thumb" data-idx="${idx}" title="Tap to add ${escapeHtml(item.name)}">
                <img src="${item.src}" alt="${escapeHtml(item.name)}" loading="lazy">
                <span class="conv-thumb-plus">+</span>
            </div>
        `).join('');

        galleryGrid.querySelectorAll('.conv-gallery-thumb').forEach(el => {
            el.addEventListener('click', () => {
                const item = candidates[Number(el.dataset.idx)];
                if (item) addGalleryItemToQueue(item);
            });
        });
    }

    function renderQueue() {
        const count = ConverterState.queue.length;
        queueBadge.textContent = `${count} selected`;

        if (!count) {
            queueList.innerHTML = `
                <div class="conv-empty-state">
                    No images selected yet. Tap <strong>+ Browse Device Files</strong> or <strong>Select from Pixora Gallery</strong>.
                </div>
            `;
            return;
        }

        queueList.innerHTML = ConverterState.queue.map((item, idx) => `
            <div class="conv-queue-item">
                <img src="${item.src}" alt="${escapeHtml(item.name)}" class="conv-queue-thumb">
                <div class="conv-queue-meta">
                    <strong>${escapeHtml(item.name)}</strong>
                    <span>${item.size ? formatBytes(item.size) : 'Ready to convert'}</span>
                </div>
                <button class="btn-secondary btn-sm conv-remove-item" data-index="${idx}" title="Remove">&times;</button>
            </div>
        `).join('');

        queueList.querySelectorAll('.conv-remove-item').forEach(btn => {
            btn.addEventListener('click', () => {
                const i = Number(btn.dataset.index);
                ConverterState.queue.splice(i, 1);
                renderQueue();
            });
        });
    }

    // Core Conversion Runner
    async function runBatchConversion() {
        if (!ConverterState.queue.length) {
            notify('Please select at least 1 image first!');
            return;
        }

        const targetFormat = formatSelect.value;
        const scale = parseFloat(scaleSelect.value) || 1;
        const quality = (parseInt(qualitySlider.value, 10) || 85) / 100;

        btnRun.disabled = true;
        btnRun.textContent = 'Processing Offline...';

        // Clear old URLs
        ConverterState.outputs.forEach(o => o.url && URL.revokeObjectURL(o.url));
        ConverterState.outputs = [];

        try {
            if (targetFormat === 'application/pdf') {
                const pdfOutput = await buildOfflinePdfFromImages(ConverterState.queue, scale, quality);
                ConverterState.outputs.push(pdfOutput);
            } else {
                for (const item of ConverterState.queue) {
                    const converted = await convertSingleImage(item, targetFormat, scale, quality);
                    ConverterState.outputs.push(converted);
                }
            }

            renderResults();
            notify(`Converted ${ConverterState.outputs.length} file(s) successfully!`);
        } catch (err) {
            console.error(err);
            notify('Conversion error: ' + err.message);
        } finally {
            btnRun.disabled = false;
            btnRun.textContent = 'Convert Now';
        }
    }

    // Convert Single Image via HTML5 Canvas
    function convertSingleImage(item, format, scale, quality) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';

            img.onload = () => {
                const width = Math.max(1, Math.round(img.naturalWidth * scale));
                const height = Math.max(1, Math.round(img.naturalHeight * scale));

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');

                // White fill for non-transparent formats
                if (format === 'image/jpeg' || format === 'image/bmp') {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillRect(0, 0, width, height);
                }

                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob((blob) => {
                    if (!blob) {
                        reject(new Error('Canvas encoding failed'));
                        return;
                    }
                    const extMap = {
                        'image/jpeg': 'jpg',
                        'image/png': 'png',
                        'image/webp': 'webp',
                        'image/bmp': 'bmp'
                    };
                    const ext = extMap[format] || 'jpg';
                    const baseName = item.name.replace(/\.[^/.]+$/, '');
                    const fileName = `${baseName}_pixora.${ext}`;

                    resolve({
                        fileName,
                        blob,
                        url: URL.createObjectURL(blob),
                        originalSize: item.size || blob.size,
                        newSize: blob.size,
                        width,
                        height
                    });
                }, format, quality);
            };

            img.onerror = () => reject(new Error(`Could not load ${item.name}`));
            img.src = item.src;
        });
    }

    /**
     * 100% Offline Zero-Dependency Image-to-PDF Generator
     * Builds a valid multi-page PDF binary directly from Canvas JPEG streams
     */
    async function buildOfflinePdfFromImages(queue, scale, quality) {
        const pages = [];
        let totalOriginalSize = 0;

        for (const item of queue) {
            totalOriginalSize += item.size || 0;
            const jpgItem = await convertSingleImage(item, 'image/jpeg', scale, quality);
            const buffer = await jpgItem.blob.arrayBuffer();
            pages.push({
                bytes: new Uint8Array(buffer),
                width: jpgItem.width,
                height: jpgItem.height
            });
            URL.revokeObjectURL(jpgItem.url);
        }

        const pdfBytes = assemblePdfDocument(pages);
        const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });

        return {
            fileName: `Pixora_Merged_${Date.now()}.pdf`,
            blob: pdfBlob,
            url: URL.createObjectURL(pdfBlob),
            originalSize: totalOriginalSize || pdfBlob.size,
            newSize: pdfBlob.size,
            width: pages[0]?.width || 0,
            height: pages[0]?.height || 0
        };
    }

    // Minimal binary PDF assembler for JPEG buffers
    function assemblePdfDocument(pages) {
        const encoder = new TextEncoder();
        const chunks = [];
        const offsets = [0];
        let byteLength = 0;

        function writeStr(str) {
            const arr = encoder.encode(str);
            chunks.push(arr);
            byteLength += arr.length;
        }

        function writeBytes(arr) {
            chunks.push(arr);
            byteLength += arr.length;
        }

        writeStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

        // Object 1: Catalog, Object 2: Pages
        const pageObjIds = [];
        let nextObjId = 3;

        for (let i = 0; i < pages.length; i++) {
            pageObjIds.push(nextObjId);
            nextObjId += 3; // Page, Content, Image XObject
        }

        // Obj 1: Catalog
        offsets[1] = byteLength;
        writeStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

        // Obj 2: Pages root
        offsets[2] = byteLength;
        const kidsRef = pageObjIds.map(id => `${id} 0 R`).join(' ');
        writeStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsRef}] /Count ${pages.length} >>\nendobj\n`);

        // Each page -> 3 objects
        pages.forEach((p, idx) => {
            const pageId = pageObjIds[idx];
            const contentId = pageId + 1;
            const imgId = pageId + 2;

            // Fit to A4 width (595pt) preserving aspect ratio
            const pdfW = 595.28;
            const pdfH = Math.round((p.height / p.width) * pdfW * 100) / 100;

            // Page object
            offsets[pageId] = byteLength;
            writeStr(
                `${pageId} 0 obj\n` +
                `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pdfW} ${pdfH}] ` +
                `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\n` +
                `endobj\n`
            );

            // Content stream
            const drawCmd = `q ${pdfW} 0 0 ${pdfH} 0 0 cm /Im0 Do Q`;
            offsets[contentId] = byteLength;
            writeStr(
                `${contentId} 0 obj\n<< /Length ${drawCmd.length} >>\nstream\n${drawCmd}\nendstream\nendobj\n`
            );

            // JPEG XObject stream
            offsets[imgId] = byteLength;
            writeStr(
                `${imgId} 0 obj\n` +
                `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} ` +
                `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\n` +
                `stream\n`
            );
            writeBytes(p.bytes);
            writeStr(`\nendstream\nendobj\n`);
        });

        const totalObjs = nextObjId;
        const xrefOffset = byteLength;
        writeStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
        for (let i = 1; i < totalObjs; i++) {
            const off = String(offsets[i] || 0).padStart(10, '0');
            writeStr(`${off} 00000 n \n`);
        }
        writeStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

        const result = new Uint8Array(byteLength);
        let pos = 0;
        for (const chunk of chunks) {
            result.set(chunk, pos);
            pos += chunk.length;
        }
        return result;
    }

    function renderResults() {
        if (!ConverterState.outputs.length) {
            resultsSection.classList.add('hidden');
            return;
        }

        resultsSection.classList.remove('hidden');
        resultsList.innerHTML = ConverterState.outputs.map((out, idx) => {
            const diffRatio = out.originalSize
                ? Math.round(((out.newSize - out.originalSize) / out.originalSize) * 100)
                : 0;
            const badgeText = diffRatio < 0 ? `${diffRatio}% smaller` : 'Ready';

            return `
                <div class="conv-result-item">
                    <div class="conv-result-info">
                        <strong>${escapeHtml(out.fileName)}</strong>
                        <span>${formatBytes(out.originalSize)} &rarr; <b>${formatBytes(out.newSize)}</b> (${badgeText})</span>
                    </div>
                    <button class="btn-primary btn-sm conv-dl-single" data-idx="${idx}">Save</button>
                </div>
            `;
        }).join('');

        resultsList.querySelectorAll('.conv-dl-single').forEach(btn => {
            btn.addEventListener('click', () => {
                const item = ConverterState.outputs[Number(btn.dataset.idx)];
                if (item) triggerDownload(item.url, item.fileName);
            });
        });
    }

    function downloadAllOutputs() {
        ConverterState.outputs.forEach((item, idx) => {
            setTimeout(() => triggerDownload(item.url, item.fileName), idx * 250);
        });
    }

    function triggerDownload(url, fileName) {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    function formatBytes(bytes) {
        if (!bytes || bytes <= 0) return '0 B';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(2) + ' MB';
    }

    function escapeHtml(str) {
        return String(str || '').replace(/[&<>"']/g, m => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[m]));
    }

    function notify(msg) {
        if (typeof window.showToast === 'function') {
            window.showToast(msg);
            return;
        }
        const container = document.getElementById('toast-container');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = 'toast-item';
        toast.style.cssText = 'background:#1E293B;color:#FFF;padding:10px 16px;border-radius:10px;margin-top:8px;box-shadow:0 4px 14px rgba(0,0,0,0.4);font-size:13px;';
        toast.textContent = msg;
        container.appendChild(toast);
        setTimeout(() => toast.remove(), 2600);
    }

    document.addEventListener('DOMContentLoaded', initConverterStudio);
})();