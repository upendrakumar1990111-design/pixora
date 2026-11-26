import os
import time
import mimetypes
from flask import Flask, send_from_directory, send_file, jsonify

WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'web')

app = Flask(__name__)

# Supported photo and video formats
IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'}
VIDEO_EXTENSIONS = {'.mp4', '.webm', '.mkv', '.mov', '.avi'}

# Folders to ignore while scanning PC (taaki code ya system files scan na hon)
SKIP_DIRS = {
    'venv', 'node_modules', '.git', '__pycache__', 'AppData',
    'static', 'templates', 'web', 'android', '$RECYCLE.BIN'
}

# In-memory map: media_id -> full file path on PC
PC_MEDIA_INDEX = {}


def get_pc_search_folders():
    """Detect user's Windows Pictures, Videos, Downloads, and Desktop folders."""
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


def scan_computer_media(max_items=350):
    """Automatically scans PC media folders for real photos and videos."""
    global PC_MEDIA_INDEX
    PC_MEDIA_INDEX.clear()

    discovered = []
    seen_paths = set()
    roots = get_pc_search_folders()

    for root_label, root_path in roots:
        for current_dir, dirnames, filenames in os.walk(root_path):
            # Remove ignored system/code directories
            dirnames[:] = [
                d for d in dirnames
                if d not in SKIP_DIRS and not d.startswith('.')
            ]

            # Limit depth to 3 levels so scanning stays super fast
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
                    # Skip tiny 0-byte or miniature icon files under 3 KB
                    if stat.st_size < 3072:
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

    # Sort newest first
    discovered.sort(key=lambda x: x['timestamp'], reverse=True)
    limited = discovered[:max_items]

    output_items = []
    for idx, item in enumerate(limited, start=1):
        media_id = f"pc_media_{idx}"
        PC_MEDIA_INDEX[media_id] = item['full_path']
        file_url = f"/api/pc-file/{media_id}"

        output_items.append({
            'id': media_id,
            'uri': file_url,
            'name': item['name'],
            'folder': item['folder'],
            'relativePath': item['relativePath'],
            'type': item['type'],
            'mimeType': item['mimeType'],
            'sizeBytes': item['sizeBytes'],
            'timestamp': item['timestamp'],
            'thumbUrl': file_url,
            'fullUrl': file_url
        })

    return output_items


@app.route('/')
def index():
    return send_from_directory(WEB_DIR, 'index.html')


@app.route('/api/pc-media')
def api_pc_media():
    """Returns automatically detected photos & videos from the user's PC."""
    items = scan_computer_media()
    return jsonify({
        'status': 'ok',
        'count': len(items),
        'items': items
    })


@app.route('/api/pc-file/<media_id>')
def api_serve_pc_file(media_id):
    """Streams the actual photo or video file from the computer's hard drive."""
    filepath = PC_MEDIA_INDEX.get(media_id)
    if not filepath or not os.path.exists(filepath):
        return "File not found", 404
    return send_file(filepath, conditional=True)


@app.route('/<path:filename>')
def serve_static(filename):
    return send_from_directory(WEB_DIR, filename)


if __name__ == '__main__':
    print("\n" + "=" * 60)
    print("  PIXORA – Real PC + Android Hybrid Media Server Running!")
    print("  Open in Browser: http://127.0.0.1:5000")
    print("  Auto-scanning PC folders: Pictures, Videos, Downloads, Desktop")
    print("=" * 60 + "\n")
    app.run(host='0.0.0.0', port=5000, debug=True)