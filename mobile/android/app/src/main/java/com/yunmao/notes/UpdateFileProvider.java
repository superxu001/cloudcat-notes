package com.yunmao.notes.mobile;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * 仅用于把应用内下载的更新 APK 以 content:// 形式授权给系统安装器读取，
 * 不对外导出，也不需要引入 AndroidX FileProvider。
 */
public class UpdateFileProvider extends ContentProvider {
    public static final String AUTHORITY = "com.yunmao.notes.mobile.updatefile";
    public static final String APK_NAME = "yunmao-update.apk";

    public static File updateDir(Context context) {
        File dir = new File(context.getCacheDir(), "update");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    public static File updateApkFile(Context context) {
        return new File(updateDir(context), APK_NAME);
    }

    public static Uri updateApkUri() {
        return Uri.parse("content://" + AUTHORITY + "/" + APK_NAME);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        if (projection == null) projection = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(projection, 1);
        Context ctx = getContext();
        File f = ctx == null ? null : updateApkFile(ctx);
        Object[] row = new Object[projection.length];
        for (int i = 0; i < projection.length; i++) {
            String col = projection[i];
            if (OpenableColumns.DISPLAY_NAME.equals(col)) row[i] = APK_NAME;
            else if (OpenableColumns.SIZE.equals(col)) row[i] = f != null && f.exists() ? f.length() : 0L;
            else row[i] = null;
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode != null && !mode.startsWith("r")) throw new FileNotFoundException("read-only provider");
        Context ctx = getContext();
        if (ctx == null) throw new FileNotFoundException("no context");
        File f = updateApkFile(ctx);
        if (!f.exists()) throw new FileNotFoundException("update apk missing");
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }
}