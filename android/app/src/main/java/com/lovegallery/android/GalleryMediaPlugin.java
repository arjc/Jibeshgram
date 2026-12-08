package com.lovegallery.android;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.view.Window;

import androidx.activity.result.ActivityResult;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;

@CapacitorPlugin(name = "GalleryMedia")
public final class GalleryMediaPlugin extends Plugin {
    private static final String TAG = "GalleryMediaPlugin";
    private GalleryDatabase database;

    @Override
    public void load() {
        database = new GalleryDatabase(getContext());
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        String profileId = call.getString("profileId");
        String kind = call.getString("kind");
        if (profileId == null || profileId.trim().isEmpty()) {
            call.reject("A profile is required before selecting media.");
            return;
        }
        if (!"upload".equals(kind) && !"avatar".equals(kind)) {
            call.reject("Unsupported media reference type.");
            return;
        }

        boolean imageOnly = "avatar".equals(kind);
        int maxItems = imageOnly ? 1 : Math.max(1, call.getData().optInt("maxItems", 100));
        Intent pickerIntent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pickerIntent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if (imageOnly) pickerIntent.setType("image/*");
            else pickerIntent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, maxItems);
        } else {
            pickerIntent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            pickerIntent.addCategory(Intent.CATEGORY_OPENABLE);
            pickerIntent.setType(imageOnly ? "image/*" : "*/*");
            if (!imageOnly) {
                pickerIntent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*" });
            }
            pickerIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, !imageOnly);
        }
        pickerIntent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, pickerIntent, "pickMediaResult");
    }

    @ActivityCallback
    private void pickMediaResult(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.resolve(new JSObject().put("items", new JSArray()));
            return;
        }

        String profileId = call.getString("profileId");
        String kind = call.getString("kind");
        boolean imageOnly = "avatar".equals(kind);
        int maxItems = imageOnly ? 1 : Math.max(1, call.getData().optInt("maxItems", 100));
        LinkedHashSet<Uri> selectedUris = new LinkedHashSet<>();
        Intent resultIntent = result.getData();
        if (resultIntent.getClipData() != null) {
            for (int index = 0; index < resultIntent.getClipData().getItemCount(); index++) {
                Uri uri = resultIntent.getClipData().getItemAt(index).getUri();
                if (uri != null) selectedUris.add(uri);
            }
        }
        if (resultIntent.getData() != null) selectedUris.add(resultIntent.getData());

        JSArray items = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        int added = 0;
        try {
            for (Uri uri : selectedUris) {
                if (added >= maxItems) break;
                String mimeType = resolver.getType(uri);
                String mediaType = getMediaType(mimeType);
                if (mediaType == null || (imageOnly && !"image".equals(mediaType))) continue;

                boolean persisted = persistReadPermission(uri);
                String fileName = getDisplayName(uri);
                String caption = removeExtension(fileName);
                GalleryDatabase.MediaRecord record = new GalleryDatabase.MediaRecord(
                    UUID.randomUUID().toString(),
                    profileId,
                    kind,
                    mediaType,
                    fileName,
                    caption,
                    uri.toString(),
                    null,
                    mimeType,
                    System.currentTimeMillis(),
                    persisted
                );
                GalleryDatabase.MediaRecord saved = database.insertOrGet(record);
                ensureVideoThumbnail(saved, uri);
                items.put(saved.toJsObject(isAccessible(uri)));
                added++;
            }
            call.resolve(new JSObject().put("items", items));
        } catch (Exception error) {
            call.reject("Selected media references could not be saved.", error);
        }
    }

    @PluginMethod
    public void getMedia(PluginCall call) {
        JSArray items = new JSArray();
        try {
            for (GalleryDatabase.MediaRecord record : database.getMedia()) {
                Uri uri = Uri.parse(record.uri);
                boolean available = isAccessible(uri);
                if (available) ensureVideoThumbnail(record, uri);
                items.put(record.toJsObject(available));
            }
            call.resolve(new JSObject().put("items", items));
        } catch (Exception error) {
            call.reject("Saved media references could not be loaded.", error);
        }
    }

    @PluginMethod
    public void putMedia(PluginCall call) {
        JSObject item = call.getObject("item");
        if (item == null) {
            call.reject("Media reference details are required.");
            return;
        }
        String id = item.optString("id", "");
        String caption = item.optString("caption", "");
        if (id.isEmpty()) {
            call.reject("The media reference has no identifier.");
            return;
        }
        try {
            database.updateCaption(id, caption);
            call.resolve();
        } catch (Exception error) {
            call.reject("Media details could not be updated.", error);
        }
    }

    @PluginMethod
    public void deleteMedia(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.trim().isEmpty()) {
            call.reject("A media reference identifier is required.");
            return;
        }
        try {
            GalleryDatabase.MediaRecord removed = database.deleteMedia(id);
            releasePermissionIfUnused(removed);
            call.resolve();
        } catch (Exception error) {
            call.reject("The media reference could not be removed.", error);
        }
    }

    @PluginMethod
    public void deleteMediaForProfile(PluginCall call) {
        String profileId = call.getString("profileId");
        if (profileId == null || profileId.trim().isEmpty()) {
            call.reject("A profile identifier is required.");
            return;
        }
        try {
            List<GalleryDatabase.MediaRecord> removed = database.deleteMediaForProfile(profileId);
            for (GalleryDatabase.MediaRecord record : removed) releasePermissionIfUnused(record);
            call.resolve();
        } catch (Exception error) {
            call.reject("Profile media references could not be removed.", error);
        }
    }

    @PluginMethod
    public void getAppState(PluginCall call) {
        try {
            String saved = database.getAppState();
            JSObject response = new JSObject();
            response.put("state", saved == null ? JSONObject.NULL : new JSObject(saved));
            call.resolve(response);
        } catch (Exception error) {
            call.reject("App metadata could not be loaded.", error);
        }
    }

    @PluginMethod
    public void putAppState(PluginCall call) {
        JSObject state = call.getObject("state");
        if (state == null) {
            call.reject("App metadata is required.");
            return;
        }
        try {
            database.putAppState(state.toString());
            call.resolve();
        } catch (Exception error) {
            call.reject("App metadata could not be saved.", error);
        }
    }

    @PluginMethod
    public void setSystemTheme(PluginCall call) {
        boolean darkMode = call.getBoolean("darkMode", false);
        getBridge().executeOnMainThread(() -> {
            Window window = getActivity().getWindow();
            int systemBarColor = Color.parseColor(darkMode ? "#101010" : "#ffffff");
            window.setStatusBarColor(systemBarColor);
            window.setNavigationBarColor(systemBarColor);
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(!darkMode);
            controller.setAppearanceLightNavigationBars(!darkMode);
            call.resolve();
        });
    }

    private boolean persistReadPermission(Uri uri) {
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
            return true;
        } catch (SecurityException | IllegalArgumentException error) {
            android.util.Log.i(TAG, "Selected media did not provide persistable access.");
            return false;
        }
    }

    private boolean isAccessible(Uri uri) {
        try (ParcelFileDescriptor descriptor = getContext().getContentResolver().openFileDescriptor(uri, "r")) {
            return descriptor != null;
        } catch (IOException | SecurityException | IllegalArgumentException error) {
            return false;
        }
    }

    private void ensureVideoThumbnail(GalleryDatabase.MediaRecord record, Uri uri) {
        if (!"video".equals(record.mediaType) || record.thumbnailUri != null) return;
        String thumbnailUri = createVideoThumbnail(uri, record.id);
        if (thumbnailUri == null) return;
        database.updateThumbnail(record.id, thumbnailUri);
        record.thumbnailUri = thumbnailUri;
    }

    private String createVideoThumbnail(Uri uri, String mediaId) {
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        Bitmap frame = null;
        Bitmap thumbnail = null;
        File thumbnailFile = getVideoThumbnailFile(mediaId);
        try {
            File directory = thumbnailFile.getParentFile();
            if (!directory.exists() && !directory.mkdirs()) {
                throw new IOException("Video thumbnail storage could not be created.");
            }

            retriever.setDataSource(getContext(), uri);
            frame = retriever.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
            if (frame == null) {
                android.util.Log.w(TAG, "No video frame was available for a thumbnail.");
                return null;
            }

            float scale = Math.min(1f, 360f / Math.max(frame.getWidth(), frame.getHeight()));
            thumbnail = scale < 1f
                ? Bitmap.createScaledBitmap(
                    frame,
                    Math.round(frame.getWidth() * scale),
                    Math.round(frame.getHeight() * scale),
                    true
                )
                : frame;

            try (FileOutputStream output = new FileOutputStream(thumbnailFile)) {
                if (!thumbnail.compress(Bitmap.CompressFormat.JPEG, 82, output)) {
                    throw new IOException("Video thumbnail could not be encoded.");
                }
            }
            return Uri.fromFile(thumbnailFile).toString();
        } catch (IOException | IllegalArgumentException | IllegalStateException | SecurityException error) {
            android.util.Log.w(TAG, "Could not generate a thumbnail for the selected video.", error);
            if (thumbnailFile.exists() && !thumbnailFile.delete()) {
                android.util.Log.w(TAG, "Could not remove an incomplete video thumbnail.");
            }
            return null;
        } finally {
            if (thumbnail != null && thumbnail != frame) thumbnail.recycle();
            if (frame != null) frame.recycle();
            try {
                retriever.release();
            } catch (IOException | RuntimeException error) {
                android.util.Log.w(TAG, "Could not release the video thumbnail decoder.", error);
            }
        }
    }

    private File getVideoThumbnailFile(String mediaId) {
        return new File(
            new File(getContext().getFilesDir(), "video-thumbnails"),
            mediaId + ".jpg"
        );
    }

    private String getDisplayName(Uri uri) {
        String fileName = null;
        try (Cursor cursor = getContext().getContentResolver().query(
            uri,
            new String[] { OpenableColumns.DISPLAY_NAME },
            null,
            null,
            null
        )) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (column >= 0) fileName = cursor.getString(column);
            }
        } catch (SecurityException error) {
            android.util.Log.w(TAG, "Could not read the selected media display name.", error);
        }
        return fileName == null || fileName.trim().isEmpty() ? "Selected media" : fileName;
    }

    private String getMediaType(String mimeType) {
        if (mimeType == null) return null;
        if (mimeType.startsWith("image/")) return "image";
        if (mimeType.startsWith("video/")) return "video";
        return null;
    }

    private String removeExtension(String fileName) {
        int extensionIndex = fileName.lastIndexOf('.');
        return extensionIndex > 0 ? fileName.substring(0, extensionIndex) : fileName;
    }

    private void releasePermissionIfUnused(GalleryDatabase.MediaRecord record) {
        if (record == null) return;
        if (record.permissionPersisted && database.countReferences(record.uri) == 0) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(
                    Uri.parse(record.uri),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (SecurityException error) {
                android.util.Log.w(TAG, "Could not release an old media URI permission.", error);
            }
        }
        if (record.thumbnailUri != null && database.countThumbnailReferences(record.thumbnailUri) == 0) {
            File thumbnailFile = getVideoThumbnailFile(record.id);
            if (thumbnailFile.exists() && !thumbnailFile.delete()) {
                android.util.Log.w(TAG, "Could not remove a video thumbnail after deleting its reference.");
            }
        }
    }
}
