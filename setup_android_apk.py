import os
import socket

def get_local_wifi_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = '127.0.0.1'
    finally:
        s.close()
    return ip


def patch_android_native_files():
    manifest_path = os.path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml')
    if not os.path.exists(manifest_path):
        return False

    with open(manifest_path, 'r', encoding='utf-8') as f:
        manifest = f.read()

    permissions_block = """
    <!-- PIXORA MediaStore & Scoped Storage Permissions (Android 9 to 15+) -->
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.CAMERA" />
"""
    if 'READ_MEDIA_IMAGES' not in manifest:
        manifest = manifest.replace('</manifest>', permissions_block + '\n</manifest>')

    if 'android:hardwareAccelerated="true"' not in manifest:
        manifest = manifest.replace('<application', '<application android:hardwareAccelerated="true" android:largeHeap="true"', 1)

    with open(manifest_path, 'w', encoding='utf-8') as f:
        f.write(manifest)

    java_dir = os.path.join('android', 'app', 'src', 'main', 'java', 'com', 'pixora', 'gallery')
    os.makedirs(java_dir, exist_ok=True)

    plugin_java_path = os.path.join(java_dir, 'PixoraMediaStorePlugin.java')
    plugin_code = """package com.pixora.gallery;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            }
        )
    }
)
public class PixoraMediaStorePlugin extends Plugin {

    private static final int DELETE_REQUEST_CODE = 9041;
    private PluginCall savedDeleteCall = null;
    private final ExecutorService ioPool = Executors.newFixedThreadPool(4);
    private File thumbCacheDir = null;

    @Override
    public void load() {
        super.load();
        thumbCacheDir = new File(getContext().getCacheDir(), "pixora_thumbs_v2");
        if (!thumbCacheDir.exists()) {
            thumbCacheDir.mkdirs();
        }
    }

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
        int limit = call.getInt("limit", 500);
        ioPool.execute(() -> {
            JSArray items = new JSArray();
            queryUri(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image", items, limit);
            queryUri(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "video", items, limit / 2);

            JSObject ret = new JSObject();
            ret.put("items", items);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getThumbnail(PluginCall call) {
        String idStr = call.getString("id");
        String uriStr = call.getString("contentUri");
        String mediaType = call.getString("mediaType", "image");

        if (idStr == null || uriStr == null) {
            call.reject("Missing id or contentUri");
            return;
        }

        ioPool.execute(() -> {
            try {
                File cachedFile = new File(thumbCacheDir, "t_" + idStr + ".jpg");
                if (cachedFile.exists() && cachedFile.length() > 256) {
                    JSObject ret = new JSObject();
                    ret.put("thumbUri", Uri.fromFile(cachedFile).toString());
                    call.resolve(ret);
                    return;
                }

                ContentResolver resolver = getContext().getContentResolver();
                Uri targetUri = Uri.parse(uriStr);
                Bitmap bmp = null;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    bmp = resolver.loadThumbnail(targetUri, new Size(360, 360), null);
                } else {
                    long numericId = Long.parseLong(idStr);
                    if ("video".equals(mediaType)) {
                        bmp = MediaStore.Video.Thumbnails.getThumbnail(
                            resolver, numericId, MediaStore.Video.Thumbnails.MINI_KIND, null
                        );
                    } else {
                        bmp = MediaStore.Images.Thumbnails.getThumbnail(
                            resolver, numericId, MediaStore.Images.Thumbnails.MINI_KIND, null
                        );
                    }
                }

                if (bmp != null) {
                    try (FileOutputStream fos = new FileOutputStream(cachedFile)) {
                        bmp.compress(Bitmap.CompressFormat.JPEG, 80, fos);
                        fos.flush();
                    }
                    bmp.recycle();

                    JSObject ret = new JSObject();
                    ret.put("thumbUri", Uri.fromFile(cachedFile).toString());
                    call.resolve(ret);
                    return;
                }
            } catch (Exception ignored) {}

            JSObject fallback = new JSObject();
            fallback.put("thumbUri", uriStr);
            call.resolve(fallback);
        });
    }

    @PluginMethod
    public void saveEditedImage(PluginCall call) {
        String base64Data = call.getString("base64Data");
        String fileName = call.getString("fileName", "PIXORA_" + System.currentTimeMillis() + ".jpg");
        String mimeType = call.getString("mimeType", "image/jpeg");
        String subFolder = call.getString("subFolder", "PIXORA Edited");
        ioPool.execute(() -> saveImageToPicturesFolder(call, base64Data, fileName, mimeType, subFolder));
    }

    @PluginMethod
    public void saveQrImage(PluginCall call) {
        String base64Data = call.getString("base64Data");
        String fileName = call.getString("fileName", "PIXORA_QR_" + System.currentTimeMillis() + ".png");
        String mimeType = call.getString("mimeType", "image/png");
        String subFolder = call.getString("subFolder", "PIXORA/QR");
        ioPool.execute(() -> saveImageToPicturesFolder(call, base64Data, fileName, mimeType, subFolder));
    }

    private void saveImageToPicturesFolder(PluginCall call, String base64Data, String fileName, String mimeType, String subFolder) {
        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Missing image data");
            return;
        }

        try {
            if (base64Data.contains(",")) {
                base64Data = base64Data.substring(base64Data.indexOf(",") + 1);
            }
            byte[] imageBytes = Base64.decode(base64Data, Base64.DEFAULT);
            ContentResolver resolver = getContext().getContentResolver();
            String relativeDir = Environment.DIRECTORY_PICTURES + "/" + subFolder;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
                values.put(MediaStore.Images.Media.RELATIVE_PATH, relativeDir);
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                Uri itemUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (itemUri == null) {
                    call.reject("Failed to create MediaStore image entry");
                    return;
                }

                try (OutputStream os = resolver.openOutputStream(itemUri)) {
                    if (os == null) {
                        call.reject("Failed to open image output stream");
                        return;
                    }
                    os.write(imageBytes);
                    os.flush();
                }

                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                resolver.update(itemUri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("contentUri", itemUri.toString());
                ret.put("folder", subFolder);
                ret.put("relativePath", "Pictures/" + subFolder);
                ret.put("displayPath", "Pictures/" + subFolder + "/" + fileName);
                ret.put("sizeBytes", imageBytes.length);
                call.resolve(ret);
            } else {
                File picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
                File targetDir = new File(picturesDir, subFolder);
                if (!targetDir.exists() && !targetDir.mkdirs()) {
                    call.reject("Could not create folder: Pictures/" + subFolder);
                    return;
                }

                File outFile = new File(targetDir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(imageBytes);
                    fos.flush();
                }

                MediaScannerConnection.scanFile(
                    getContext(),
                    new String[]{ outFile.getAbsolutePath() },
                    new String[]{ mimeType },
                    null
                );

                Uri fileUri = getShareableUriForFile(outFile);
                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("contentUri", fileUri.toString());
                ret.put("folder", subFolder);
                ret.put("relativePath", "Pictures/" + subFolder);
                ret.put("displayPath", "Pictures/" + subFolder + "/" + fileName);
                ret.put("sizeBytes", imageBytes.length);
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Image save failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void savePdfDocument(PluginCall call) {
        String base64Data = call.getString("base64Data");
        String fileName = call.getString("fileName", "PIXORA_Document_" + System.currentTimeMillis() + ".pdf");
        String subFolder = call.getString("subFolder", "PIXORA/PDF");

        ioPool.execute(() -> {
            if (base64Data == null || base64Data.isEmpty()) {
                call.reject("Missing PDF data");
                return;
            }
            String cleanB64 = base64Data;
            String finalName = fileName.toLowerCase().endsWith(".pdf") ? fileName : fileName + ".pdf";

            try {
                if (cleanB64.contains(",")) {
                    cleanB64 = cleanB64.substring(cleanB64.indexOf(",") + 1);
                }
                byte[] pdfBytes = Base64.decode(cleanB64, Base64.DEFAULT);
                ContentResolver resolver = getContext().getContentResolver();

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    String relativeDir = Environment.DIRECTORY_DOCUMENTS + "/" + subFolder;
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, finalName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir);
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                    Uri collectionUri = MediaStore.Files.getContentUri("external");
                    Uri itemUri = resolver.insert(collectionUri, values);

                    if (itemUri == null) {
                        relativeDir = Environment.DIRECTORY_DOWNLOADS + "/" + subFolder;
                        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir);
                        itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    }

                    if (itemUri == null) {
                        call.reject("Failed to create MediaStore PDF entry");
                        return;
                    }

                    try (OutputStream os = resolver.openOutputStream(itemUri)) {
                        if (os == null) {
                            call.reject("Failed to open PDF output stream");
                            return;
                        }
                        os.write(pdfBytes);
                        os.flush();
                    }

                    values.clear();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(itemUri, values, null, null);

                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("contentUri", itemUri.toString());
                    ret.put("folder", subFolder);
                    ret.put("relativePath", relativeDir);
                    ret.put("displayPath", relativeDir + "/" + finalName);
                    ret.put("sizeBytes", pdfBytes.length);
                    call.resolve(ret);
                } else {
                    File docsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
                    File targetDir = new File(docsDir, subFolder);
                    if (!targetDir.exists() && !targetDir.mkdirs()) {
                        call.reject("Could not create folder: Documents/" + subFolder);
                        return;
                    }

                    File outFile = new File(targetDir, finalName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(pdfBytes);
                        fos.flush();
                    }

                    MediaScannerConnection.scanFile(
                        getContext(),
                        new String[]{ outFile.getAbsolutePath() },
                        new String[]{ "application/pdf" },
                        null
                    );

                    Uri fileUri = getShareableUriForFile(outFile);
                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("contentUri", fileUri.toString());
                    ret.put("folder", subFolder);
                    ret.put("relativePath", "Documents/" + subFolder);
                    ret.put("displayPath", "Documents/" + subFolder + "/" + finalName);
                    ret.put("sizeBytes", pdfBytes.length);
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject("PDF save failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openFileUri(PluginCall call) {
        String uriStr = call.getString("contentUri");
        String mimeType = call.getString("mimeType", "application/pdf");

        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing contentUri");
            return;
        }

        try {
            Uri uri = Uri.parse(uriStr);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, mimeType);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            Intent chooser = Intent.createChooser(intent, "Open with");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No app found to open this file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void shareFileUri(PluginCall call) {
        String uriStr = call.getString("contentUri");
        String mimeType = call.getString("mimeType", "*/*");
        String title = call.getString("title", "Share from PIXORA");

        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing contentUri");
            return;
        }

        try {
            Uri uri = Uri.parse(uriStr);
            Intent shareIntent = new Intent(Intent.ACTION_SEND);
            shareIntent.setType(mimeType);
            shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(shareIntent, title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("shared", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to share file: " + e.getMessage());
        }
    }

    private Uri getShareableUriForFile(File file) {
        try {
            String authority = getContext().getPackageName() + ".fileprovider";
            return FileProvider.getUriForFile(getContext(), authority, file);
        } catch (Exception ignored) {
            return Uri.fromFile(file);
        }
    }

    @PluginMethod
    public void deleteMedia(PluginCall call) {
        JSArray uriStrings = call.getArray("uris");
        if (uriStrings == null || uriStrings.length() == 0) {
            JSObject ret = new JSObject();
            ret.put("deleted", false);
            call.resolve(ret);
            return;
        }

        ContentResolver resolver = getContext().getContentResolver();
        List<Uri> targetUris = new ArrayList<>();

        try {
            for (int i = 0; i < uriStrings.length(); i++) {
                String u = uriStrings.getString(i);
                if (u != null && u.startsWith("content://")) {
                    targetUris.add(Uri.parse(u));
                }
            }

            if (targetUris.isEmpty()) {
                JSObject ret = new JSObject();
                ret.put("deleted", true);
                call.resolve(ret);
                return;
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                PendingIntent pi = MediaStore.createDeleteRequest(resolver, targetUris);
                savedDeleteCall = call;
                getActivity().startIntentSenderForResult(
                    pi.getIntentSender(),
                    DELETE_REQUEST_CODE,
                    null, 0, 0, 0
                );
                return;
            } else {
                int count = 0;
                for (Uri u : targetUris) {
                    count += resolver.delete(u, null, null);
                }
                JSObject ret = new JSObject();
                ret.put("deleted", count > 0);
                call.resolve(ret);
            }
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("deleted", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        super.handleOnActivityResult(requestCode, resultCode, data);
        if (requestCode == DELETE_REQUEST_CODE && savedDeleteCall != null) {
            JSObject ret = new JSObject();
            ret.put("deleted", resultCode == Activity.RESULT_OK);
            savedDeleteCall.resolve(ret);
            savedDeleteCall = null;
        }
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
                String idStr = String.valueOf(id);

                JSObject obj = new JSObject();
                obj.put("id", idStr);
                obj.put("contentUri", contentUri.toString());
                obj.put("displayName", cursor.getString(nameCol));
                obj.put("bucketDisplayName", bucketCol >= 0 && cursor.getString(bucketCol) != null ? cursor.getString(bucketCol) : "Camera");
                obj.put("size", sizeCol >= 0 ? cursor.getLong(sizeCol) : 0);
                obj.put("width", wCol >= 0 ? cursor.getInt(wCol) : 1920);
                obj.put("height", hCol >= 0 ? cursor.getInt(hCol) : 1080);
                obj.put("mimeType", mimeCol >= 0 ? cursor.getString(mimeCol) : "image/jpeg");
                obj.put("dateModified", dateCol >= 0 ? cursor.getLong(dateCol) : (System.currentTimeMillis() / 1000));
                obj.put("mediaType", mediaType);

                // If disk thumbnail cache exists, attach immediately for 0ms load
                File cachedThumb = new File(thumbCacheDir, "t_" + idStr + ".jpg");
                if (cachedThumb.exists() && cachedThumb.length() > 256) {
                    obj.put("cachedThumbUri", Uri.fromFile(cachedThumb).toString());
                }

                items.put(obj);
                count++;
            }
        } catch (Exception ignored) {}
    }
}
"""
    with open(plugin_java_path, 'w', encoding='utf-8') as f:
        f.write(plugin_code)

    main_act_path = os.path.join(java_dir, 'MainActivity.java')
    main_act_code = """package com.pixora.gallery;

import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PixoraMediaStorePlugin.class);
        super.onCreate(savedInstanceState);
        enableHighRefreshRateAndHardwareWebView();
    }

    private void enableHighRefreshRateAndHardwareWebView() {
        try {
            // Request highest supported refresh rate (120Hz / 90Hz) from Android WindowManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Display display = getWindowManager().getDefaultDisplay();
                Display.Mode[] modes = display.getSupportedModes();
                Display.Mode bestMode = null;
                float maxHz = 60f;
                for (Display.Mode m : modes) {
                    if (m.getRefreshRate() > maxHz) {
                        maxHz = m.getRefreshRate();
                        bestMode = m;
                    }
                }
                if (bestMode != null) {
                    WindowManager.LayoutParams params = getWindow().getAttributes();
                    params.preferredDisplayModeId = bestMode.getModeId();
                    getWindow().setAttributes(params);
                }
            }

            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

                WebSettings settings = webView.getSettings();
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    settings.setOffscreenPreRaster(true);
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
            }
        } catch (Exception ignored) {}
    }
}
"""
    with open(main_act_path, 'w', encoding='utf-8') as f:
        f.write(main_act_code)

    return True


if __name__ == '__main__':
    import sys
    if '--patch-android' in sys.argv:
        patch_android_native_files()
        sys.exit(0)
    patch_android_native_files()
    print(f"PIXORA Server Link: http://{get_local_wifi_ip()}:5000")
