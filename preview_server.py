import base64
import io
import os
import shutil
import time
import mimetypes
from flask import Flask, send_from_directory, send_file, jsonify, request, Response

try:
    from PIL import Image, ImageOps
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(BASE_DIR, 'web')
TRASH_DIR = os.path.join(BASE_DIR, '.pixora_trash')
os.makedirs(TRASH_DIR, exist_ok=True)

app = Flask(__name__)

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'}
VIDEO_EXTENSIONS = {'.mp4', '.webm', '.mkv', '.mov', '.avi'}

SKIP_DIRS = {
    'venv', 'node_modules', '.git', '__pycache__', 'AppData',
    'static', 'templates', 'web', 'android', '$RECYCLE.BIN', '.pixora_trash'
}

PC_MEDIA_INDEX = {}
PC_PDF_INDEX = {}
THUMB_CACHE = {}
TRASH_MANIFEST = {}


def get_user_folder(folder_name):
    user_home = os.path.expanduser('~')
    direct = os.path.join(user_home, folder_name)
    if os.path.exists(direct):
        return direct
    onedrive = os.path.join(user_home, 'OneDrive', folder_name)
    if os.path.exists(onedrive):
        return onedrive
    fallback = os.path.join(BASE_DIR, folder_name)
    os.makedirs(fallback, exist_ok=True)
    return fallback


def get_pc_search_folders():
    user_home = os.path.expanduser('~')
    onedrive_home = os.path.join(user_home, 'OneDrive')
    target_names = ['Pictures', 'Videos', 'Downloads', 'Desktop']
    search_roots = []

    for base in [user_home, onedrive_home]:
        if not os.path.exists(base):
            continue
        for name in target_names:
            folder_path = os.path.join(base, name)
            if os.path.exists(folder_path) and os.path.isdir(folder_path):
                search_roots.append((name, folder_path))
    return search_roots


def scan_computer_media(max_items=450):
    global PC_MEDIA_INDEX
    PC_MEDIA_INDEX.clear()

    discovered = []
    seen_paths = set()
    roots = get_pc_search_folders()

    for root_label, root_path in roots:
        for current_dir, dirnames, filenames in os.walk(root_path):
            dirnames[:] = [
                d for d in dirnames
                if d not in SKIP_DIRS and not d.startswith('.')
            ]

            rel_from_root = os.path.relpath(current_dir, root_path)
            if rel_from_root != '.' and rel_from_root.count(os.sep) > 3:
                continue

            for fname in filenames:
                if fname.startswith('.'):
                    continue

                ext = os.path.splitext(fname)[1].lower()
                is_img = ext in IMAGE_EXTENSIONS
                is_vid = ext in VIDEO_EXTENSIONS
                if not is_img and not is_vid:
                    continue

                full_path = os.path.abspath(os.path.join(current_dir, fname))
                if full_path in seen_paths:
                    continue

                try:
                    stat = os.stat(full_path)
                    if stat.st_size < 512:
                        continue

                    seen_paths.add(full_path)
                    folder_name = os.path.basename(current_dir)
                    if folder_name.lower() in {'pc', 'onedrive', ''}:
                        folder_name = root_label

                    rel_display = f"{root_label}/{folder_name}" if folder_name != root_label else root_label

                    discovered.append({
                        'full_path': full_path,
                        'name': fname,
                        'folder': folder_name,
                        'relativePath': rel_display,
                        'type': 'video' if is_vid else 'image',
                        'mimeType': mimetypes.guess_type(full_path)[0] or ('video/mp4' if is_vid else 'image/jpeg'),
                        'sizeBytes': stat.st_size,
                        'timestamp': int(stat.st_mtime * 1000)
                    })
                except OSError:
                    continue

    discovered.sort(key=lambda x: x['timestamp'], reverse=True)
    limited = discovered[:max_items]

    output_items = []
    for idx, item in enumerate(limited, start=1):
        media_id = f"pc_media_{idx}_{item['timestamp']}"
        PC_MEDIA_INDEX[media_id] = item['full_path']
        full_url = f"/api/pc-file/{media_id}"
        thumb_url = f"/api/pc-thumb/{media_id}" if item['type'] == 'image' else full_url

        output_items.append({
            'id': media_id,
            'uri': full_url,
            'name': item['name'],
            'folder': item['folder'],
            'relativePath': item['relativePath'],
            'type': item['type'],
            'mimeType': item['mimeType'],
            'sizeBytes': item['sizeBytes'],
            'timestamp': item['timestamp'],
            'thumbUrl': thumb_url,
            'fullUrl': full_url
        })

    return output_items


@app.route('/')
def index():
    return send_from_directory(WEB_DIR, 'index.html')


@app.route('/api/pc-media')
def api_pc_media():
    items = scan_computer_media()
    return jsonify({'status': 'ok', 'count': len(items), 'items': items})


@app.route('/api/pc-thumb/<media_id>')
def api_serve_pc_thumb(media_id):
    filepath = PC_MEDIA_INDEX.get(media_id)
    if not filepath and media_id in TRASH_MANIFEST:
        filepath = TRASH_MANIFEST[media_id].get('trash_path')

    if not filepath or not os.path.exists(filepath):
        return "File not found", 404

    if HAS_PIL:
        if media_id in THUMB_CACHE:
            resp = Response(THUMB_CACHE[media_id], mimetype='image/jpeg')
            resp.headers['Cache-Control'] = 'public, max-age=86400'
            return resp
        try:
            with Image.open(filepath) as im:
                im = ImageOps.exif_transpose(im)
                im = im.convert('RGB')
                im.thumbnail((640, 640), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                im.save(buf, format='JPEG', quality=88, optimize=True)
                jpeg_bytes = buf.getvalue()
                if len(THUMB_CACHE) < 500:
                    THUMB_CACHE[media_id] = jpeg_bytes
                resp = Response(jpeg_bytes, mimetype='image/jpeg')
                resp.headers['Cache-Control'] = 'public, max-age=86400'
                return resp
        except Exception:
            pass

    resp = send_file(filepath, conditional=True)
    resp.headers['Cache-Control'] = 'public, max-age=86400'
    return resp


@app.route('/api/pc-file/<media_id>')
def api_serve_pc_file(media_id):
    filepath = PC_MEDIA_INDEX.get(media_id)
    if not filepath and media_id in TRASH_MANIFEST:
        filepath = TRASH_MANIFEST[media_id].get('trash_path')

    if not filepath or not os.path.exists(filepath):
        return "File not found", 404
    return send_file(filepath, conditional=True)


@app.route('/api/pc-pdf/<pdf_id>')
def api_serve_pc_pdf(pdf_id):
    filepath = PC_PDF_INDEX.get(pdf_id)
    if not filepath or not os.path.exists(filepath):
        return "PDF not found", 404
    return send_file(filepath, mimetype='application/pdf', as_attachment=False)


@app.route('/api/pc-save-edited', methods=['POST'])
def api_pc_save_edited():
    data = request.get_json(silent=True) or {}
    file_name = os.path.basename(data.get('fileName') or f"PIXORA_Edited_{int(time.time() * 1000)}.jpg")
    b64_data = data.get('base64Data') or ''
    mime_type = data.get('mimeType') or 'image/jpeg'
    sub_folder = (data.get('subFolder') or 'PIXORA Edited').strip('/\\')
    width = int(data.get('width') or 1024)
    height = int(data.get('height') or 1024)

    if ',' in b64_data:
        b64_data = b64_data.split(',', 1)[1]
    if not b64_data:
        return jsonify({'status': 'error', 'message': 'Empty image payload'}), 400

    pictures_root = get_user_folder('Pictures')
    target_dir = os.path.join(pictures_root, *sub_folder.split('/'))
    os.makedirs(target_dir, exist_ok=True)

    full_path = os.path.abspath(os.path.join(target_dir, file_name))
    raw_bytes = base64.b64decode(b64_data)
    with open(full_path, 'wb') as f:
        f.write(raw_bytes)

    ts = int(time.time() * 1000)
    media_id = f"pc_media_saved_{ts}_{len(PC_MEDIA_INDEX) + 1}"
    PC_MEDIA_INDEX[media_id] = full_path
    full_url = f"/api/pc-file/{media_id}"
    thumb_url = f"/api/pc-thumb/{media_id}"
    folder_label = os.path.basename(target_dir)

    new_item = {
        'id': media_id,
        'uri': full_url,
        'name': file_name,
        'folder': folder_label,
        'relativePath': f"Pictures/{sub_folder}",
        'displayPath': f"Pictures/{sub_folder}/{file_name}",
        'type': 'image',
        'mimeType': mime_type,
        'sizeBytes': len(raw_bytes),
        'width': width,
        'height': height,
        'timestamp': ts,
        'thumbUrl': thumb_url,
        'fullUrl': full_url
    }
    return jsonify({'status': 'ok', 'saved': True, 'item': new_item, 'displayPath': new_item['displayPath']})


@app.route('/api/pc-save-pdf', methods=['POST'])
def api_pc_save_pdf():
    """Creates Documents/PIXORA/PDF automatically and writes the PDF to real storage."""
    data = request.get_json(silent=True) or {}
    file_name = os.path.basename(data.get('fileName') or f"PIXORA_Document_{int(time.time() * 1000)}.pdf")
    if not file_name.lower().endswith('.pdf'):
        file_name += '.pdf'

    b64_data = data.get('base64Data') or ''
    sub_folder = (data.get('subFolder') or 'PIXORA/PDF').strip('/\\')

    if ',' in b64_data:
        b64_data = b64_data.split(',', 1)[1]
    if not b64_data:
        return jsonify({'status': 'error', 'message': 'Empty PDF payload'}), 400

    docs_root = get_user_folder('Documents')
    target_dir = os.path.join(docs_root, *sub_folder.split('/'))
    os.makedirs(target_dir, exist_ok=True)

    full_path = os.path.abspath(os.path.join(target_dir, file_name))
    raw_bytes = base64.b64decode(b64_data)
    with open(full_path, 'wb') as f:
        f.write(raw_bytes)

    ts = int(time.time() * 1000)
    pdf_id = f"pc_pdf_{ts}_{len(PC_PDF_INDEX) + 1}"
    PC_PDF_INDEX[pdf_id] = full_path
    open_url = f"/api/pc-pdf/{pdf_id}"

    return jsonify({
        'status': 'ok',
        'saved': True,
        'fileName': file_name,
        'contentUri': open_url,
        'openUrl': open_url,
        'folder': sub_folder,
        'relativePath': f"Documents/{sub_folder}",
        'displayPath': f"Documents/{sub_folder}/{file_name}",
        'fullDiskPath': full_path,
        'sizeBytes': len(raw_bytes)
    })


@app.route('/api/pc-trash', methods=['POST'])
def api_pc_move_to_trash():
    data = request.get_json(silent=True) or {}
    media_id = data.get('id')
    filepath = PC_MEDIA_INDEX.get(media_id)

    if not filepath or not os.path.exists(filepath):
        return jsonify({'status': 'ok', 'moved': False})

    try:
        safe_name = f"{media_id}_{os.path.basename(filepath)}"
        trash_path = os.path.join(TRASH_DIR, safe_name)
        shutil.move(filepath, trash_path)
        TRASH_MANIFEST[media_id] = {
            'original_path': filepath,
            'trash_path': trash_path
        }
        PC_MEDIA_INDEX.pop(media_id, None)
        return jsonify({'status': 'ok', 'moved': True})
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500


@app.route('/api/pc-restore', methods=['POST'])
def api_pc_restore_from_trash():
    data = request.get_json(silent=True) or {}
    media_id = data.get('id')
    info = TRASH_MANIFEST.get(media_id)

    if not info or not os.path.exists(info['trash_path']):
        return jsonify({'status': 'ok', 'restored': False})

    try:
        orig_dir = os.path.dirname(info['original_path'])
        os.makedirs(orig_dir, exist_ok=True)
        shutil.move(info['trash_path'], info['original_path'])
        PC_MEDIA_INDEX[media_id] = info['original_path']
        TRASH_MANIFEST.pop(media_id, None)
        return jsonify({'status': 'ok', 'restored': True})
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 500


@app.route('/api/pc-permanent-delete', methods=['POST'])
def api_pc_permanent_delete():
    data = request.get_json(silent=True) or {}
    ids = data.get('ids') or ([data.get('id')] if data.get('id') else [])
    deleted_count = 0

    for media_id in ids:
        target_path = None
        if media_id in TRASH_MANIFEST:
            target_path = TRASH_MANIFEST[media_id].get('trash_path')
            TRASH_MANIFEST.pop(media_id, None)
        elif media_id in PC_MEDIA_INDEX:
            target_path = PC_MEDIA_INDEX.get(media_id)
            PC_MEDIA_INDEX.pop(media_id, None)

        THUMB_CACHE.pop(media_id, None)

        if target_path and os.path.exists(target_path):
            try:
                os.remove(target_path)
                deleted_count += 1
            except OSError:
                pass

    return jsonify({'status': 'ok', 'deletedCount': deleted_count})


@app.route('/<path:filename>')
def serve_static(filename):
    return send_from_directory(WEB_DIR, filename)


if __name__ == '__main__':
    print("\n" + "=" * 60)
    print("  PIXORA – High-DPI Liquid Glass Media Server Running!")
    print("  Open in Browser: http://127.0.0.1:5000")
    print("=" * 60 + "\n")
    app.run(host='0.0.0.0', port=5000, debug=True)
