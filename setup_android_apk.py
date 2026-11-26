import os
import socket

def get_local_wifi_ip():
    """Finds the computer's local Wi-Fi / Hotspot IPv4 address for phone connection."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = '127.0.0.1'
    finally:
        s.close()
    return ip


def create_github_cloud_apk_workflow():
    """
    Creates a GitHub Actions workflow so the user can build a real Android .APK
    in the cloud for FREE without installing 10GB Android Studio on their PC.
    """
    wf_dir = os.path.join('.github', 'workflows')
    os.makedirs(wf_dir, exist_ok=True)
    wf_path = os.path.join(wf_dir, 'build-apk.yml')

    yml_content = """name: Build PIXORA Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build_apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout Pixora Code
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Setup Java JDK 17 for Android
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Install Capacitor Dependencies
        run: |
          npm install
          if [ ! -d "android" ]; then
            npx cap add android
          fi
          npx cap sync android

      - name: Inject Android MediaStore Permissions & Native Bridge
        run: python3 setup_android_apk.py --patch-android

      - name: Build Debug APK with Gradle
        working-directory: ./android
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: Upload Ready-to-Install PIXORA APK
        uses: actions/upload-artifact@v4
        with:
          name: PIXORA-Android-APK
          path: android/app/build/outputs/apk/debug/app-debug.apk
"""
    with open(wf_path, 'w', encoding='utf-8') as f:
        f.write(yml_content)
    print("  [✓] Created Free Cloud APK Builder: .github/workflows/build-apk.yml")


def patch_android_native_files():
    """
    If the 'android/' folder exists, injects Android 10-14 Media permissions
    and the native Java MediaStore auto-scanner plugin.
    """
    manifest_path = os.path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml')
    if not os.path.exists(manifest_path):
        return False

    # 1. Patch AndroidManifest.xml with MediaStore Permissions
    with open(manifest_path, 'r', encoding='utf-8') as f:
        manifest = f.read()

    permissions_block = """
    <!-- PIXORA MediaStore Permissions (Android 10 to Android 14+) -->
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.CAMERA" />
"""
    if 'READ_MEDIA_IMAGES' not in manifest:
        manifest = manifest.replace('</manifest>', permissions_block + '\n</manifest>')
        with open(manifest_path, 'w', encoding='utf-8') as f:
            f.write(manifest)
        print("  [✓] Added Android 13/14 Photo & Video permissions to AndroidManifest.xml")

    # 2. Create Native Java MediaStore Plugin
    java_dir = os.path.join('android', 'app', 'src', 'main', 'java', 'com', 'pixora', 'gallery')
    os.makedirs(java_dir, exist_ok=True)

    plugin_java_path = os.path.join(java_dir, 'PixoraMediaStorePlugin.java')
    plugin_code = """package com.pixora.gallery;

import android.Manifest;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "PixoraMediaStore",
    permissions = {
        @Permission(
            alias = "media13",
            strings = {
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            }
        ),
        @Permission(
            alias = "storageLegacy",
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
        )
    }
)
public class PixoraMediaStorePlugin extends Plugin {

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        String alias = Build.VERSION.SDK_INT >= 33 ? "media13" : "storageLegacy";
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("state", "granted");
            call.resolve(ret);
        } else {
            requestPermissionForAlias(alias, call, "mediaPermsCallback");
        }
    }

    @PermissionCallback
    private void mediaPermsCallback(PluginCall call) {
        String alias = Build.VERSION.SDK_INT >= 33 ? "media13" : "storageLegacy";
        JSObject ret = new JSObject();
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            ret.put("state", "granted");
        } else {
            ret.put("state", "partial");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getMedia(PluginCall call) {
        int limit = call.getInt("limit", 400);
        JSArray items = new JSArray();

        queryUri(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image", items, limit);
        queryUri(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "video", items, limit / 2);

        JSObject ret = new JSObject();
        ret.put("items", items);
        call.resolve(ret);
    }

    private void queryUri(Uri baseUri, String mediaType, JSArray items, int maxCount) {
        String[] projection = new String[]{
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.BUCKET_DISPLAY_NAME,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.WIDTH,
            MediaStore.MediaColumns.HEIGHT,
            MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.DATE_MODIFIED
        };

        String sortOrder = MediaStore.MediaColumns.DATE_MODIFIED + " DESC";

        try (Cursor cursor = getContext().getContentResolver().query(baseUri, projection, null, null, sortOrder)) {
            if (cursor == null) return;
            int count = 0;
            int idCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
            int nameCol = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME);
            int bucketCol = cursor.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
            int sizeCol = cursor.getColumnIndex(MediaStore.MediaColumns.SIZE);
            int wCol = cursor.getColumnIndex(MediaStore.MediaColumns.WIDTH);
            int hCol = cursor.getColumnIndex(MediaStore.MediaColumns.HEIGHT);
            int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
            int dateCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATE_MODIFIED);

            while (cursor.moveToNext() && count < maxCount) {
                long id = cursor.getLong(idCol);
                Uri contentUri = ContentUris.withAppendedId(baseUri, id);

                JSObject obj = new JSObject();
                obj.put("id", String.valueOf(id));
                obj.put("contentUri", contentUri.toString());
                obj.put("displayName", cursor.getString(nameCol));
                obj.put("bucketDisplayName", bucketCol >= 0 && cursor.getString(bucketCol) != null ? cursor.getString(bucketCol) : "Camera");
                obj.put("size", sizeCol >= 0 ? cursor.getLong(sizeCol) : 0);
                obj.put("width", wCol >= 0 ? cursor.getInt(wCol) : 1920);
                obj.put("height", hCol >= 0 ? cursor.getInt(hCol) : 1080);
                obj.put("mimeType", mimeCol >= 0 ? cursor.getString(mimeCol) : "image/jpeg");
                obj.put("dateModified", dateCol >= 0 ? cursor.getLong(dateCol) : (System.currentTimeMillis() / 1000));
                obj.put("mediaType", mediaType);

                items.put(obj);
                count++;
            }
        } catch (Exception ignored) {}
    }
}
"""
    with open(plugin_java_path, 'w', encoding='utf-8') as f:
        f.write(plugin_code)

    # 3. Register Plugin in MainActivity.java
    main_act_path = os.path.join(java_dir, 'MainActivity.java')
    main_act_code = """package com.pixora.gallery;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PixoraMediaStorePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
"""
    with open(main_act_path, 'w', encoding='utf-8') as f:
        f.write(main_act_code)

    print("  [✓] Injected Native Android MediaStore Auto-Scanner (PixoraMediaStorePlugin.java)")
    return True


if __name__ == '__main__':
    import sys
    if '--patch-android' in sys.argv:
        patch_android_native_files()
        sys.exit(0)

    ip = get_local_wifi_ip()
    print("\n" + "=" * 64)
    print("  PIXORA – ANDROID PHONE INSTALL & APK SETUP ASSISTANT")
    print("=" * 64)
    create_github_cloud_apk_workflow()
    patched = patch_android_native_files()

    print("\n  [TARIKA 1: ABHI 1 MINUTE ME PHONE PAR CHALAYEIN (WI-FI)]")
    print("  1. Apne PC aur Android Phone ko same Wi-Fi ya Phone Hotspot se connect karein.")
    print("  2. Terminal me server chalu rakhein: python preview_server.py")
    print(f"  3. Apne Android Phone ke Chrome browser me ye exact link kholein:")
    print(f"     👉  http://{ip}:5000")
    print("=" * 64 + "\n")