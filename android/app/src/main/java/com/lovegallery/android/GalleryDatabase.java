package com.lovegallery.android;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import com.getcapacitor.JSObject;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

final class GalleryDatabase extends SQLiteOpenHelper {
    private static final String DATABASE_NAME = "love-gallery-metadata.db";
    private static final int DATABASE_VERSION = 2;
    private static final String MEDIA_TABLE = "media_references";
    private static final String STATE_TABLE = "app_state";

    GalleryDatabase(Context context) {
        super(context, DATABASE_NAME, null, DATABASE_VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase database) {
        database.execSQL(
            "CREATE TABLE " + MEDIA_TABLE + " (" +
                "id TEXT PRIMARY KEY NOT NULL, " +
                "profile_id TEXT NOT NULL, " +
                "kind TEXT NOT NULL, " +
                "media_type TEXT NOT NULL, " +
                "file_name TEXT NOT NULL, " +
                "caption TEXT NOT NULL, " +
                "uri TEXT NOT NULL, " +
                "thumbnail_uri TEXT, " +
                "mime_type TEXT NOT NULL, " +
                "created_at INTEGER NOT NULL, " +
                "permission_persisted INTEGER NOT NULL)"
        );
        database.execSQL(
            "CREATE UNIQUE INDEX media_reference_identity ON " + MEDIA_TABLE +
                "(profile_id, kind, uri)"
        );
        database.execSQL(
            "CREATE TABLE " + STATE_TABLE + " (" +
                "id INTEGER PRIMARY KEY CHECK (id = 1), " +
                "state_json TEXT NOT NULL)"
        );
    }

    @Override
    public void onUpgrade(SQLiteDatabase database, int oldVersion, int newVersion) {
        if (oldVersion < 1) onCreate(database);
        if (oldVersion >= 1 && oldVersion < 2) {
            database.execSQL("ALTER TABLE " + MEDIA_TABLE + " ADD COLUMN thumbnail_uri TEXT");
        }
    }

    synchronized MediaRecord insertOrGet(MediaRecord record) {
        SQLiteDatabase database = getWritableDatabase();
        try (Cursor cursor = database.query(
            MEDIA_TABLE,
            null,
            "profile_id = ? AND kind = ? AND uri = ?",
            new String[] { record.profileId, record.kind, record.uri },
            null,
            null,
            null
        )) {
            if (cursor.moveToFirst()) {
                MediaRecord existing = readMediaRecord(cursor);
                if (record.permissionPersisted && !existing.permissionPersisted) {
                    ContentValues values = new ContentValues();
                    values.put("permission_persisted", 1);
                    database.update(MEDIA_TABLE, values, "id = ?", new String[] { existing.id });
                    existing.permissionPersisted = true;
                }
                return existing;
            }
        }

        ContentValues values = new ContentValues();
        values.put("id", record.id);
        values.put("profile_id", record.profileId);
        values.put("kind", record.kind);
        values.put("media_type", record.mediaType);
        values.put("file_name", record.fileName);
        values.put("caption", record.caption);
        values.put("uri", record.uri);
        values.put("mime_type", record.mimeType);
        values.put("created_at", record.createdAt);
        values.put("permission_persisted", record.permissionPersisted ? 1 : 0);
        database.insertOrThrow(MEDIA_TABLE, null, values);
        return record;
    }

    synchronized List<MediaRecord> getMedia() {
        List<MediaRecord> records = new ArrayList<>();
        try (Cursor cursor = getReadableDatabase().query(
            MEDIA_TABLE,
            null,
            null,
            null,
            null,
            null,
            "created_at DESC"
        )) {
            while (cursor.moveToNext()) records.add(readMediaRecord(cursor));
        }
        return records;
    }

    synchronized MediaRecord getMedia(String id) {
        try (Cursor cursor = getReadableDatabase().query(
            MEDIA_TABLE,
            null,
            "id = ?",
            new String[] { id },
            null,
            null,
            null
        )) {
            return cursor.moveToFirst() ? readMediaRecord(cursor) : null;
        }
    }

    synchronized void updateCaption(String id, String caption) {
        ContentValues values = new ContentValues();
        values.put("caption", caption);
        if (getWritableDatabase().update(MEDIA_TABLE, values, "id = ?", new String[] { id }) == 0) {
            throw new IllegalArgumentException("The selected media reference no longer exists.");
        }
    }

    synchronized void updateThumbnail(String id, String thumbnailUri) {
        ContentValues values = new ContentValues();
        values.put("thumbnail_uri", thumbnailUri);
        if (getWritableDatabase().update(MEDIA_TABLE, values, "id = ?", new String[] { id }) == 0) {
            throw new IllegalArgumentException("The selected media reference no longer exists.");
        }
    }

    synchronized MediaRecord deleteMedia(String id) {
        MediaRecord record = getMedia(id);
        if (record != null) {
            getWritableDatabase().delete(MEDIA_TABLE, "id = ?", new String[] { id });
        }
        return record;
    }

    synchronized List<MediaRecord> deleteMediaForProfile(String profileId) {
        List<MediaRecord> removed = new ArrayList<>();
        SQLiteDatabase database = getWritableDatabase();
        database.beginTransaction();
        try {
            try (Cursor cursor = database.query(
                MEDIA_TABLE,
                null,
                "profile_id = ?",
                new String[] { profileId },
                null,
                null,
                null
            )) {
                while (cursor.moveToNext()) removed.add(readMediaRecord(cursor));
            }
            database.delete(MEDIA_TABLE, "profile_id = ?", new String[] { profileId });
            database.setTransactionSuccessful();
        } finally {
            database.endTransaction();
        }
        return removed;
    }

    synchronized int countReferences(String uri) {
        try (Cursor cursor = getReadableDatabase().rawQuery(
            "SELECT COUNT(*) FROM " + MEDIA_TABLE + " WHERE uri = ?",
            new String[] { uri }
        )) {
            return cursor.moveToFirst() ? cursor.getInt(0) : 0;
        }
    }

    synchronized int countThumbnailReferences(String thumbnailUri) {
        try (Cursor cursor = getReadableDatabase().rawQuery(
            "SELECT COUNT(*) FROM " + MEDIA_TABLE + " WHERE thumbnail_uri = ?",
            new String[] { thumbnailUri }
        )) {
            return cursor.moveToFirst() ? cursor.getInt(0) : 0;
        }
    }

    synchronized String getAppState() {
        try (Cursor cursor = getReadableDatabase().query(
            STATE_TABLE,
            new String[] { "state_json" },
            "id = 1",
            null,
            null,
            null,
            null
        )) {
            return cursor.moveToFirst() ? cursor.getString(0) : null;
        }
    }

    synchronized void putAppState(String state) {
        ContentValues values = new ContentValues();
        values.put("id", 1);
        values.put("state_json", state);
        getWritableDatabase().insertWithOnConflict(STATE_TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE);
    }

    static MediaRecord readMediaRecord(Cursor cursor) {
        return new MediaRecord(
            cursor.getString(cursor.getColumnIndexOrThrow("id")),
            cursor.getString(cursor.getColumnIndexOrThrow("profile_id")),
            cursor.getString(cursor.getColumnIndexOrThrow("kind")),
            cursor.getString(cursor.getColumnIndexOrThrow("media_type")),
            cursor.getString(cursor.getColumnIndexOrThrow("file_name")),
            cursor.getString(cursor.getColumnIndexOrThrow("caption")),
            cursor.getString(cursor.getColumnIndexOrThrow("uri")),
            cursor.isNull(cursor.getColumnIndexOrThrow("thumbnail_uri"))
                ? null
                : cursor.getString(cursor.getColumnIndexOrThrow("thumbnail_uri")),
            cursor.getString(cursor.getColumnIndexOrThrow("mime_type")),
            cursor.getLong(cursor.getColumnIndexOrThrow("created_at")),
            cursor.getInt(cursor.getColumnIndexOrThrow("permission_persisted")) == 1
        );
    }

    static final class MediaRecord {
        final String id;
        final String profileId;
        final String kind;
        final String mediaType;
        final String fileName;
        final String caption;
        final String uri;
        String thumbnailUri;
        final String mimeType;
        final long createdAt;
        boolean permissionPersisted;

        MediaRecord(
            String id,
            String profileId,
            String kind,
            String mediaType,
            String fileName,
            String caption,
            String uri,
            String thumbnailUri,
            String mimeType,
            long createdAt,
            boolean permissionPersisted
        ) {
            this.id = id;
            this.profileId = profileId;
            this.kind = kind;
            this.mediaType = mediaType;
            this.fileName = fileName;
            this.caption = caption;
            this.uri = uri;
            this.thumbnailUri = thumbnailUri;
            this.mimeType = mimeType;
            this.createdAt = createdAt;
            this.permissionPersisted = permissionPersisted;
        }

        JSObject toJsObject(boolean available) throws JSONException {
            JSObject item = new JSObject();
            item.put("id", id);
            item.put("profileId", profileId);
            item.put("kind", kind);
            item.put("mediaType", mediaType);
            item.put("fileName", fileName);
            item.put("caption", caption);
            item.put("uri", uri);
            item.put("thumbnailUri", thumbnailUri == null ? JSONObject.NULL : thumbnailUri);
            item.put("mimeType", mimeType);
            item.put("createdAt", createdAt);
            item.put("permissionPersisted", permissionPersisted);
            item.put("available", available);
            return item;
        }
    }
}
