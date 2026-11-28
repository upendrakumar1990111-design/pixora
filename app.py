import os
from flask import Flask, render_template, send_from_directory, jsonify

app = Flask(__name__)

# Ensure templates auto-reload during development
app.config['TEMPLATES_AUTO_RELOAD'] = True


@app.route('/')
def index():
    """Serve the primary mobile-first App Shell."""
    return render_template('index.html')


@app.route('/api/health')
def health_check():
    """Simple health check endpoint for offline/online verification and hosting."""
    return jsonify({
        "status": "online",
        "app": "PIXORA",
        "version": "1.0.0-phase1"
    })


# Pre-configured root routes for Phase 2 PWA files
@app.route('/manifest.json')
def serve_manifest():
    return send_from_directory(app.root_path, 'manifest.json', mimetype='application/manifest+json')


@app.route('/service-worker.js')
def serve_sw():
    response = send_from_directory(app.root_path, 'service-worker.js', mimetype='application/javascript')
    response.headers['Service-Worker-Allowed'] = '/'
    response.headers['Cache-Control'] = 'no-cache'
    return response


if __name__ == '__main__':
    # host='0.0.0.0' allows you to open Pixora on your Android phone over local Wi-Fi
    port = int(os.environ.get('PORT', 5000))
    print("\n" + "=" * 55)
    print("  PIXORA – Gallery & Media Toolkit is running!")
    print(f"  Local PC URL:   http://127.0.0.1:{port}")
    print("  Keep this terminal window open while using the app.")
    print("=" * 55 + "\n")
    app.run(host='0.0.0.0', port=port, debug=True)
