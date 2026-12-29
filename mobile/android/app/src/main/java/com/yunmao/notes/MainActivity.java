package com.yunmao.notes.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 云猫笔记 Android 原生壳：
 * - 纯 WebView 加载内置 mobile/www 资源（无网络依赖）
 * - 提供文件保存、震动、外链跳转、系统栏配色等 JS 桥接
 * - 返回键优先交给页面内 window.__mBack() 处理
 */
public class MainActivity extends Activity {
    private static final String TAG = "YunmaoNotes";
    private static final String START_URL = "file:///android_asset/index.html";
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_QR_SCAN = 1002;
    private static final int REQ_LOCAL_NETWORK = 1003;

    private WebView mWebView;
    private FrameLayout mRootView;
    private boolean mLocalPermissionRequesting = false;
    private ValueCallback<Uri[]> mFilePathCallback;
    private boolean mBackPending = false;
    private boolean mPendingUpdateInstall = false;
    private long mLastBackAt = 0L;
    private final Handler mMainHandler = new Handler(Looper.getMainLooper());
    private final Object mNotesDbLock = new Object();
    private SQLiteDatabase mNotesDb;
    private boolean mNotesTx = false;
    private String mNotesDbError = "";
    private volatile File mHotWebDir = null;
    private volatile boolean mHotWebConfirmed = false;
    private volatile boolean mWebReadyNotified = false;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface", "ClickableViewAccessibility"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);

        // 临时维护入口：adb am start ... --ez exportDb true 时只把应用私有数据库复制到「下载/云猫笔记」，
        // 不加载 WebView、不写入/修改数据库，导出后立即退出。
        if (getIntent() != null && getIntent().getBooleanExtra("exportDb", false)) {
            String exportResult = exportNotesDbForDebug();
            Log.i(TAG, "exportDb: " + exportResult);
            finish();
            return;
        }

        final int splashBg = Color.parseColor("#F8FAFF");
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(splashBg);
        mRootView = root;

        mWebView = new WebView(this);
        mWebView.setBackgroundColor(splashBg);
        mWebView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        mWebView.setVerticalScrollBarEnabled(true);
        mWebView.setHorizontalScrollBarEnabled(false);
        mWebView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(mWebView);
        setContentView(root);

        configureWebView();
        setupEdgeToEdge(root);
        registerPredictiveBack();
        applySystemBars(false, true);
        initHotWebState();
        mWebView.loadUrl(activeStartUrl());
    }

    /** Android 15+ 强制 edge-to-edge；给内容区补上状态栏 / 导航栏 / 输入法安全区，保持原有布局。 */
    @SuppressWarnings("deprecation")
    private void setupEdgeToEdge(final FrameLayout root) {
        if (Build.VERSION.SDK_INT < 35) return;
        Window w = getWindow();
        w.setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int left, top, right, bottom;
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    left = bars.left;
                    top = bars.top;
                    right = bars.right;
                    bottom = Math.max(bars.bottom, ime.bottom);
                } else {
                    left = insets.getSystemWindowInsetLeft();
                    top = insets.getSystemWindowInsetTop();
                    right = insets.getSystemWindowInsetRight();
                    bottom = Math.max(insets.getSystemWindowInsetBottom(),
                            Math.max(insets.getStableInsetBottom(), 0));
                }
                v.setPadding(left, top, right, bottom);
                return insets;
            }
        });
        root.requestApplyInsets();
    }

    private void registerPredictiveBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    new OnBackInvokedCallback() {
                        @Override
                        public void onBackInvoked() {
                            handleBackPress();
                        }
                    });
        }
    }

    private boolean hasLocalNetworkPermission() {
        try {
            if (Build.VERSION.SDK_INT < 37) return true;
            return checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable t) {
            Log.w(TAG, "hasLocalNetworkPermission failed", t);
            return Build.VERSION.SDK_INT < 37;
        }
    }

    private String localNetworkPermissionState() {
        try {
            if (Build.VERSION.SDK_INT < 37) return "granted";
            return hasLocalNetworkPermission() ? "granted" : "denied";
        } catch (Throwable t) {
            Log.w(TAG, "localNetworkPermissionState failed", t);
            return "granted";
        }
    }

    private void requestLocalNetworkPermission() {
        try {
            if (Build.VERSION.SDK_INT < 37 || hasLocalNetworkPermission() || mLocalPermissionRequesting) return;
            mLocalPermissionRequesting = true;
            requestPermissions(new String[]{ Manifest.permission.ACCESS_LOCAL_NETWORK }, REQ_LOCAL_NETWORK);
        } catch (Throwable e) {
            mLocalPermissionRequesting = false;
            Log.w(TAG, "requestLocalNetworkPermission failed", e);
            deliverLocalNetworkPermissionResult("denied");
        }
    }

    private void deliverLocalNetworkPermissionResult(final String state) {
        final WebView webView = mWebView;
        if (webView == null) return;
        mMainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    String js = "(function(){try{if(window.__mLocalNetworkPermissionResult)window.__mLocalNetworkPermissionResult("
                            + JSONObject.quote(state == null ? "denied" : state) + ");}catch(e){}})()";
                    webView.evaluateJavascript(js, null);
                } catch (Exception e) {
                    Log.w(TAG, "deliverLocalNetworkPermissionResult failed", e);
                }
            }
        });
    }

    private void launchUpdateInstaller() {
        try {
            File f = UpdateFileProvider.updateApkFile(this);
            if (!f.exists()) return;
            Intent it = new Intent(Intent.ACTION_VIEW);
            it.setDataAndType(UpdateFileProvider.updateApkUri(), "application/vnd.android.package-archive");
            it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(it);
        } catch (Throwable e) {
            Log.w(TAG, "launch update installer failed", e);
            toastUi("无法打开系统安装器：" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        try {
            if (mWebView != null) {
                deliverLocalNetworkPermissionResult(localNetworkPermissionState());
            }
        } catch (Throwable t) {
            Log.w(TAG, "onResume permission state failed", t);
        }
        try {
            if (mPendingUpdateInstall && Build.VERSION.SDK_INT >= 26
                    && getPackageManager().canRequestPackageInstalls()
                    && UpdateFileProvider.updateApkFile(this).exists()) {
                mPendingUpdateInstall = false;
                launchUpdateInstaller();
            }
        } catch (Throwable t) {
            Log.w(TAG, "auto install pending update failed", t);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_LOCAL_NETWORK) {
            try {
                mLocalPermissionRequesting = false;
                boolean granted = grantResults != null && grantResults.length > 0
                        && grantResults[0] == PackageManager.PERMISSION_GRANTED;
                deliverLocalNetworkPermissionResult(granted ? "granted" : "denied");
            } catch (Throwable t) {
                Log.w(TAG, "handle local network permission result failed", t);
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    private String exportNotesDbForDebug() {
        try {
            File dir = getFilesDir();
            File db = new File(dir, "cloudcat.db");
            if (!db.exists()) return "ERR: cloudcat.db not found";
            String ts = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new java.util.Date());
            AndroidHost host = new AndroidHost();
            byte[] bytes = java.nio.file.Files.readAllBytes(db.toPath());
            String p1 = host.saveBytes("cloudcat-phone-" + ts + ".db", "application/octet-stream", bytes);
            File wal = new File(dir, "cloudcat.db-wal");
            String p2 = "";
            if (wal.exists() && wal.length() > 0) {
                byte[] wbytes = java.nio.file.Files.readAllBytes(wal.toPath());
                p2 = host.saveBytes("cloudcat-phone-" + ts + ".db-wal", "application/octet-stream", wbytes);
            }
            return "OK " + p1 + (p2.isEmpty() ? "" : " | " + p2);
        } catch (Exception e) {
            Log.e(TAG, "exportDb failed", e);
            return "ERR " + e;
        }
    }

    private void configureWebView() {
        WebSettings s = mWebView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        // 本地 file:// 页面中使用了 iframe 与子模块、画布导出等，需要放开跨源读取
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        // 不使用系统缩放：移动端布局由 390px 宽视口 + 响应式 CSS 适配
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            s.setSafeBrowsingEnabled(false);
        }
        mWebView.addJavascriptInterface(new AndroidHost(), "AndroidHost");

        mWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl());
            }

            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(Uri.parse(url));
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Log.e(TAG, "WebView renderer gone, crash=" + (detail != null && detail.didCrash()));
                if (view == null) return true;
                if (view == mWebView) {
                    // 页面渲染进程异常退出时不再让系统直接杀掉整个 App：销毁旧 WebView 后重建 Activity，
                    // 页面重新从本地 SQLite 恢复，避免用户看到突然闪退回桌面。
                    try { view.removeJavascriptInterface("AndroidHost"); } catch (Throwable ignored) {}
                    try { view.stopLoading(); } catch (Throwable ignored) {}
                    if (mRootView != null) {
                        try { mRootView.removeView(view); } catch (Throwable ignored) {}
                    }
                    try { view.setWebChromeClient(null); } catch (Throwable ignored) {}
                    try { view.setWebViewClient(null); } catch (Throwable ignored) {}
                    try { view.destroy(); } catch (Throwable ignored) {}
                    mWebView = null;
                    if (!isFinishing() && !isDestroyed()) {
                        try { recreate(); } catch (Throwable t) {
                            Log.e(TAG, "recreate after renderer gone failed", t);
                            finish();
                        }
                    }
                    return true;
                }
                try { view.destroy(); } catch (Throwable ignored) {}
                return true;
            }
        });

        mWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                if (mFilePathCallback != null) {
                    mFilePathCallback.onReceiveValue(null);
                    mFilePathCallback = null;
                }
                mFilePathCallback = filePathCallback;
                try {
                    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(resolveChooserMime(fileChooserParams));
                    if (fileChooserParams != null
                            && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    mFilePathCallback = null;
                    toastUi("无法打开文件选择器");
                    return false;
                }
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage consoleMessage) {
                if (consoleMessage != null) {
                    Log.d(TAG, consoleMessage.message() + " @" + consoleMessage.lineNumber());
                }
                return true;
            }
        });

        mWebView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimetype, long contentLength) {
                if (url == null) return;
                if (url.startsWith("data:")) {
                    // 页面内导出的 data URL 由 JS 桥接保存；这里兜底提示
                    toastUi("请点击页面内的导出按钮保存文件");
                    return;
                }
                openExternal(url);
            }
        });
    }

    private String resolveChooserMime(WebChromeClient.FileChooserParams params) {
        if (params == null) return "*/*";
        String[] accepts = params.getAcceptTypes();
        if (accepts == null || accepts.length == 0) return "*/*";
        boolean hasImage = false, hasOther = false;
        for (String a : accepts) {
            if (a == null || a.trim().isEmpty()) continue;
            String v = a.trim().toLowerCase(Locale.ROOT);
            if (v.startsWith("image/") || v.equals(".png") || v.equals(".jpg") || v.equals(".jpeg")
                    || v.equals(".webp") || v.equals(".gif") || v.equals(".heic")) {
                hasImage = true;
            } else if (!v.equals("*/*")) {
                hasOther = true;
            }
        }
        return hasImage && !hasOther ? "image/*" : "*/*";
    }

    private boolean handleUrl(Uri uri) {
        if (uri == null) return true;
        String scheme = uri.getScheme();
        scheme = scheme == null ? "" : scheme.toLowerCase(Locale.ROOT);
        if (scheme.equals("file") || scheme.equals("about") || scheme.equals("data")
                || scheme.equals("blob") || scheme.equals("javascript")) {
            return false;
        }
        if (scheme.equals("http") || scheme.equals("https")
                || scheme.equals("mailto") || scheme.equals("tel")) {
            openExternal(uri.toString());
            return true;
        }
        return true;
    }

    private void openExternal(String url) {
        if (url == null || url.trim().isEmpty()) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            toastUi("无法打开链接");
        }
    }

    private void toastUi(final String msg) {
        if (msg == null) return;
        mMainHandler.post(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void applySystemBars(final boolean dark) {
        applySystemBars(dark, false);
    }

    private void applySystemBars(final boolean dark, final boolean splash) {
        Window w = getWindow();
        int bg = dark ? Color.parseColor("#0E1013") : (splash ? Color.parseColor("#F8FAFF") : Color.WHITE);
        if (mRootView != null) mRootView.setBackgroundColor(bg);
        if (mWebView != null) mWebView.setBackgroundColor(bg);
        if (Build.VERSION.SDK_INT >= 35) {
            // targetSdk 37：系统强制 edge-to-edge，状态栏 / 导航栏透明，由根布局底色和安全区承接
            w.setStatusBarColor(Color.TRANSPARENT);
            w.setNavigationBarColor(Color.TRANSPARENT);
        } else {
            w.setStatusBarColor(bg);
            w.setNavigationBarColor(bg);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = w.getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark ? 0 : mask, mask);
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int flags = w.getDecorView().getSystemUiVisibility();
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                if (dark) {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                } else {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            w.getDecorView().setSystemUiVisibility(flags);
        }
        if (Build.VERSION.SDK_INT == Build.VERSION_CODES.O) {
            // Android 8.0 不支持浅色导航栏图标，避免白底白图标
            w.setNavigationBarColor(Color.parseColor("#1B1F24"));
        }
    }

    private void deliverQrScanResult(final String text, final String error) {
        final WebView webView = mWebView;
        if (webView == null) return;
        mMainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    String js = "(function(){try{if(window.__mQrScanResult)window.__mQrScanResult("
                            + JSONObject.quote(text == null ? "" : text) + ","
                            + JSONObject.quote(error == null ? "" : error) + ");}catch(e){}})()";
                    webView.evaluateJavascript(js, null);
                } catch (Exception e) {
                    Log.w(TAG, "deliverQrScanResult failed", e);
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_QR_SCAN) {
            String text = "";
            String error = "";
            if (data != null) {
                String t = data.getStringExtra("text");
                String e = data.getStringExtra("error");
                if (t != null) text = t;
                if (e != null) error = e;
            }
            if (resultCode != Activity.RESULT_OK && error.isEmpty()) error = "cancel";
            deliverQrScanResult(text, error);
            return;
        }
        if (requestCode == REQ_FILE_CHOOSER) {
            if (mFilePathCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            mFilePathCallback.onReceiveValue(results);
            mFilePathCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        handleBackPress();
    }

    private boolean isImeVisible() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsets wi = getWindow().getDecorView().getRootWindowInsets();
                return wi != null && wi.isVisible(WindowInsets.Type.ime());
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private void hideIme() {
        try {
            InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
            if (imm != null && mWebView != null) {
                imm.hideSoftInputFromWindow(mWebView.getWindowToken(), 0);
            }
        } catch (Throwable ignored) {}
    }

    private void handleBackPress() {
        // 正在改笔记名/正文时，返回键先收起软键盘，不能直接触发页面返回或退出 App
        if (isImeVisible()) {
            hideIme();
            return;
        }
        long now = SystemClock.uptimeMillis();
        if (mBackPending || now - mLastBackAt < 180) return;
        mLastBackAt = now;
        mBackPending = true;
        mWebView.evaluateJavascript(
                "(function(){try{return (window.__mBack && window.__mBack()) ? '1' : '0';}catch(e){return '0';}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        mBackPending = false;
                        boolean consumed = value != null && value.contains("1");
                        if (consumed) return;
                        if (mWebView != null && mWebView.canGoBack()) {
                            mWebView.goBack();
                        } else {
                            finish();
                        }
                    }
                });
    }

    @Override
    protected void onDestroy() {
        synchronized (mNotesDbLock) {
            if (mNotesDb != null) {
                if (mNotesTx) {
                    try { mNotesDb.endTransaction(); } catch (Exception ignored) {}
                    mNotesTx = false;
                }
                try { mNotesDb.close(); } catch (Exception ignored) {}
                mNotesDb = null;
            }
        }
        if (mWebView != null) {
            mWebView.removeJavascriptInterface("AndroidHost");
            mWebView.stopLoading();
            mWebView.setWebChromeClient(null);
            mWebView.setWebViewClient(null);
            mWebView.destroy();
            mWebView = null;
        }
        super.onDestroy();
    }

    /* ---------- Web 页面包热更新：优先加载私有目录 current，异常自动回退上一版或内置 assets ---------- */
    private File hotWebRoot() { return new File(getFilesDir(), "web"); }
    private File hotWebCurrentDir() { return new File(hotWebRoot(), "current"); }
    private File hotWebPreviousDir() { return new File(hotWebRoot(), "previous"); }
    private File hotWebStageDir() { return new File(hotWebRoot(), "stage"); }
    private File hotWebMetaFile() { return new File(hotWebRoot(), "meta.json"); }
    private File hotWebPrevMetaFile() { return new File(hotWebRoot(), "meta.prev.json"); }
    private File hotWebPrefsFile() { return new File(hotWebRoot(), "prefs-import.json"); }

    private String activeStartUrl() {
        File dir = mHotWebDir;
        if (dir != null) {
            File idx = new File(dir, "index.html");
            if (idx.isFile()) return Uri.fromFile(idx).toString();
        }
        return START_URL;
    }

    private void saveWebPrefsImport(String prefsJson) {
        try {
            if (prefsJson == null || prefsJson.trim().isEmpty() || "null".equals(prefsJson.trim())) return;
            File f = hotWebPrefsFile();
            File parent = f.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            File tmp = new File(parent, f.getName() + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try {
                out.write(prefsJson.getBytes(StandardCharsets.UTF_8));
                out.flush();
            } finally {
                try { out.close(); } catch (Exception ignored) {}
            }
            if (f.exists()) f.delete();
            tmp.renameTo(f);
        } catch (Throwable t) {
            Log.w(TAG, "saveWebPrefsImport failed", t);
        }
    }

    private String takeWebPrefsImport() {
        try {
            File f = hotWebPrefsFile();
            if (!f.isFile()) return "";
            String raw = new String(java.nio.file.Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            f.delete();
            return raw;
        } catch (Throwable t) {
            return "";
        }
    }

    private JSONObject readJsonFile(File f) {
        try {
            if (f == null || !f.isFile()) return null;
            return new JSONObject(new String(java.nio.file.Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
        } catch (Throwable t) {
            return null;
        }
    }

    private boolean writeJsonFileAtomic(File f, JSONObject o) {
        try {
            File parent = f.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            File tmp = new File(parent, f.getName() + ".tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try {
                out.write(o.toString().getBytes(StandardCharsets.UTF_8));
                out.flush();
            } finally {
                try { out.close(); } catch (Exception ignored) {}
            }
            if (f.exists()) f.delete();
            return tmp.renameTo(f);
        } catch (Throwable t) {
            Log.w(TAG, "writeJsonFileAtomic failed: " + f.getName(), t);
            return false;
        }
    }

    private void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) {
                for (File k : kids) deleteRecursive(k);
            }
        }
        f.delete();
    }

    private void initHotWebState() {
        try {
            // 安装新 APK 后先清掉上一版遗留的热更新页面包，确保首次启动使用新 APK 内置页面与原生桥协议；
            // 同一 APK 版本内后续下载的页面包仍按 current / previous 正常热切换。
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                int code = Build.VERSION.SDK_INT >= 28 ? (int) pi.getLongVersionCode() : pi.versionCode;
                android.content.SharedPreferences sp = getSharedPreferences("yunmao_shell", MODE_PRIVATE);
                int last = sp.getInt("lastVersionCode", 0);
                if (last != code) {
                    if (last != 0 || hotWebCurrentDir().exists()) {
                        deleteRecursive(hotWebRoot());
                        Log.i(TAG, "app version changed " + last + " -> " + code + ", cleared old hot web bundle");
                    }
                    sp.edit().putInt("lastVersionCode", code).apply();
                }
            } catch (Throwable t) {
                Log.w(TAG, "checkHotWebVersion failed", t);
            }
            File current = hotWebCurrentDir();
            if (!new File(current, "index.html").isFile()) {
                mHotWebDir = null;
                mHotWebConfirmed = false;
                return;
            }
            JSONObject meta = readJsonFile(hotWebMetaFile());
            mHotWebDir = current;
            mHotWebConfirmed = meta != null && meta.optBoolean("confirmed", false);
            mWebReadyNotified = false;
            if (!mHotWebConfirmed) scheduleHotWebWatchdog();
        } catch (Throwable t) {
            Log.w(TAG, "initHotWebState failed", t);
            mHotWebDir = null;
        }
    }

    private void scheduleHotWebWatchdog() {
        mMainHandler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (isFinishing() || isDestroyed()) return;
                if (!mWebReadyNotified && mHotWebDir != null && !mHotWebConfirmed) {
                    rollbackHotWeb("页面包加载异常，已恢复上一版本");
                }
            }
        }, 15000);
    }

    private boolean confirmHotWebReady() {
        mWebReadyNotified = true;
        if (mHotWebDir == null) return false;
        if (!mHotWebConfirmed) {
            mHotWebConfirmed = true;
            JSONObject meta = readJsonFile(hotWebMetaFile());
            if (meta == null) meta = new JSONObject();
            try { meta.put("confirmed", true); } catch (Exception ignored) {}
            writeJsonFileAtomic(hotWebMetaFile(), meta);
        }
        return true;
    }

    private void rollbackHotWeb(final String msg) {
        File current = hotWebCurrentDir();
        File prev = hotWebPreviousDir();
        File meta = hotWebMetaFile();
        File prevMeta = hotWebPrevMetaFile();
        boolean restored = false;
        try {
            deleteRecursive(current);
            if (new File(prev, "index.html").isFile() && prev.renameTo(current)) {
                if (prevMeta.isFile()) {
                    if (meta.exists()) meta.delete();
                    prevMeta.renameTo(meta);
                } else {
                    JSONObject m = new JSONObject();
                    m.put("confirmed", true);
                    writeJsonFileAtomic(meta, m);
                }
                mHotWebDir = current;
                mHotWebConfirmed = true;
                restored = true;
            }
        } catch (Throwable t) {
            Log.w(TAG, "rollbackHotWeb failed", t);
        }
        if (!restored) {
            mHotWebDir = null;
            mHotWebConfirmed = false;
            try { if (meta.exists()) meta.delete(); } catch (Exception ignored) {}
        }
        mWebReadyNotified = true;
        if (mWebView != null) {
            try { mWebView.clearCache(true); } catch (Exception ignored) {}
            mWebView.loadUrl(activeStartUrl());
        }
        toastUi(msg == null ? "页面包加载异常，已恢复" : msg);
    }

    private void activateHotWebAndReload(String prefsJson) {
        File current = hotWebCurrentDir();
        if (!new File(current, "index.html").isFile()) {
            toastUi("页面包不存在，请重新下载");
            return;
        }
        if (prefsJson != null && !prefsJson.isEmpty()) saveWebPrefsImport(prefsJson);
        mHotWebDir = current;
        mHotWebConfirmed = false;
        mWebReadyNotified = false;
        if (mWebView != null) {
            try { mWebView.clearCache(true); } catch (Exception ignored) {}
            mWebView.loadUrl(activeStartUrl());
        }
        scheduleHotWebWatchdog();
    }

    private String activeWebBundleInfo() {
        if (mHotWebDir == null) return "";
        JSONObject meta = readJsonFile(hotWebMetaFile());
        if (meta == null) return "0||1";
        return meta.optInt("webCode", 0) + "|" + meta.optString("versionName", "") + "|1";
    }

    private boolean unzipToDir(File zip, File dest) throws Exception {
        deleteRecursive(dest);
        if (!dest.mkdirs()) return false;
        String destCanon = dest.getCanonicalPath();
        int entries = 0;
        long total = 0L;
        ZipInputStream zis = new ZipInputStream(new FileInputStream(zip));
        try {
            byte[] buf = new byte[16384];
            ZipEntry e;
            while ((e = zis.getNextEntry()) != null) {
                entries++;
                if (entries > 6000) throw new IllegalStateException("页面包文件过多");
                String name = e.getName() == null ? "" : e.getName().replace('\\', '/');
                if (name.isEmpty() || name.startsWith("__MACOSX/") || name.endsWith(".DS_Store")) {
                    zis.closeEntry();
                    continue;
                }
                if (name.startsWith("/") || name.contains("../")) throw new IllegalStateException("页面包路径不安全");
                File out = new File(dest, name);
                String canon = out.getCanonicalPath();
                if (!canon.equals(destCanon) && !canon.startsWith(destCanon + File.separator)) {
                    throw new IllegalStateException("页面包路径不安全");
                }
                if (e.isDirectory()) {
                    out.mkdirs();
                    zis.closeEntry();
                    continue;
                }
                File parent = out.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                FileOutputStream fos = new FileOutputStream(out);
                try {
                    int n;
                    while ((n = zis.read(buf)) > 0) {
                        fos.write(buf, 0, n);
                        total += n;
                        if (total > 200L * 1024 * 1024) throw new IllegalStateException("页面包过大");
                    }
                    fos.flush();
                } finally {
                    try { fos.close(); } catch (Exception ignored) {}
                }
                zis.closeEntry();
            }
        } finally {
            try { zis.close(); } catch (Exception ignored) {}
        }
        return new File(dest, "index.html").isFile();
    }

    private long currentVersionCode() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Throwable t) {
            return 0;
        }
    }

    private String installWebBundleZip(File zipFile, String versionName, int webCode, String sha) {
        File stage = hotWebStageDir();
        try {
            if (!unzipToDir(zipFile, stage)) return "@@ERR@@页面包内容不完整";
            // 页面包可附带清单 web-bundle.json（开源版打包脚本生成）：声明最低客户端版本与页面包版本号
            JSONObject manifest = readJsonFile(new File(stage, "web-bundle.json"));
            if (manifest != null) {
                long minNative = manifest.optLong("minNativeVersionCode", 0);
                if (minNative > 0 && minNative > currentVersionCode()) {
                    return "@@ERR@@该页面更新需要新版客户端，请下载并安装新版 APK";
                }
                if (manifest.optInt("webCode", 0) > 0) webCode = manifest.optInt("webCode", webCode);
                String vn = manifest.optString("webVersion", "");
                if (vn != null && !vn.isEmpty()) versionName = vn;
            }
            File current = hotWebCurrentDir();
            File previous = hotWebPreviousDir();
            JSONObject oldMeta = readJsonFile(hotWebMetaFile());
            boolean hadCurrent = current.exists();
            if (hadCurrent) {
                deleteRecursive(previous);
                if (!current.renameTo(previous)) return "@@ERR@@无法切换页面包";
                if (oldMeta != null) writeJsonFileAtomic(hotWebPrevMetaFile(), oldMeta);
            } else {
                deleteRecursive(previous);
            }
            if (!stage.renameTo(current)) {
                if (hadCurrent && previous.exists()) previous.renameTo(current);
                return "@@ERR@@无法启用页面包";
            }
            JSONObject meta = new JSONObject();
            meta.put("versionName", versionName == null ? "" : versionName);
            meta.put("webCode", webCode);
            meta.put("sha256", sha == null ? "" : sha);
            meta.put("confirmed", false);
            meta.put("installedAt", System.currentTimeMillis());
            writeJsonFileAtomic(hotWebMetaFile(), meta);
            return "@@OK@@" + (versionName == null ? "" : versionName);
        } catch (Throwable t) {
            Log.w(TAG, "installWebBundleZip failed", t);
            String msg = t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage();
            return "@@ERR@@" + msg.replace("\n", " ");
        } finally {
            deleteRecursive(stage);
            try { if (zipFile.exists()) zipFile.delete(); } catch (Exception ignored) {}
        }
    }

    /** JS 桥接对象：在 mobile.js 中通过 window.AndroidHost.* 调用 */
    public class AndroidHost {
        @JavascriptInterface
        public void toast(String msg) {
            toastUi(msg);
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            int duration = Math.max(8, Math.min(ms, 120));
            try {
                Vibrator v;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager vm = (VibratorManager) getSystemService(VIBRATOR_MANAGER_SERVICE);
                    v = vm == null ? null : vm.getDefaultVibrator();
                } else {
                    v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                }
                if (v != null && v.hasVibrator()) {
                    v.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE));
                }
            } catch (Exception e) {
                Log.w(TAG, "vibrate failed", e);
            }
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openExternal(url);
                }
            });
        }

        @JavascriptInterface
        public void setSystemBar(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applySystemBars(dark);
                }
            });
        }

        @JavascriptInterface
        public void startQrScan() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(MainActivity.this, QrScanActivity.class);
                        startActivityForResult(intent, REQ_QR_SCAN);
                    } catch (Throwable e) {
                        Log.w(TAG, "startQrScan failed", e);
                        deliverQrScanResult("", "camera_unavailable");
                    }
                }
            });
        }

        @JavascriptInterface
        public String getLocalNetworkPermissionState() {
            try {
                return localNetworkPermissionState();
            } catch (Throwable t) {
                Log.w(TAG, "getLocalNetworkPermissionState failed", t);
                return "granted";
            }
        }

        @JavascriptInterface
        public boolean ensureLocalNetworkPermission() {
            try {
                if (hasLocalNetworkPermission()) return true;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        requestLocalNetworkPermission();
                    }
                });
                return false;
            } catch (Throwable t) {
                Log.w(TAG, "ensureLocalNetworkPermission failed", t);
                return true;
            }
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Exception e) {
                        Log.w(TAG, "openAppSettings failed", e);
                        toastUi("无法打开应用设置");
                    }
                }
            });
        }

        @JavascriptInterface
        public String getLocalIpv4() {
            try {
                java.util.Enumeration<java.net.NetworkInterface> ifs = java.net.NetworkInterface.getNetworkInterfaces();
                String fallback = "";
                while (ifs != null && ifs.hasMoreElements()) {
                    java.net.NetworkInterface ni = ifs.nextElement();
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    java.util.Enumeration<java.net.InetAddress> addrs = ni.getInetAddresses();
                    while (addrs != null && addrs.hasMoreElements()) {
                        java.net.InetAddress addr = addrs.nextElement();
                        if (addr.isLoopbackAddress() || addr.isLinkLocalAddress()) continue;
                        String host = addr.getHostAddress();
                        if (host == null || host.indexOf(':') >= 0) continue;
                        String name = ni.getName() == null ? "" : ni.getName().toLowerCase(Locale.ROOT);
                        if (name.startsWith("wlan") || name.startsWith("wifi")) return host;
                        if (fallback.isEmpty()) fallback = host;
                    }
                }
                return fallback;
            } catch (Exception e) {
                Log.w(TAG, "getLocalIpv4 failed", e);
                return "";
            }
        }

        @JavascriptInterface
        public String getVersion() {
            return "4.24.2-mobile.1";
        }

        @JavascriptInterface
        public String saveText(String filename, String mime, String text) {
            try {
                byte[] bytes = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
                return saveBytes(filename, mime, bytes);
            } catch (Exception e) {
                Log.e(TAG, "saveText failed", e);
                toastUi("保存失败：" + e.getMessage());
                return "ERR:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public String saveBase64(String filename, String mime, String base64) {
            try {
                if (base64 == null) throw new IllegalArgumentException("empty data");
                String data = base64;
                int comma = data.indexOf(',');
                if (data.startsWith("data:") && comma >= 0) {
                    data = data.substring(comma + 1);
                }
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                return saveBytes(filename, mime, bytes);
            } catch (Exception e) {
                Log.e(TAG, "saveBase64 failed", e);
                toastUi("保存失败：" + e.getMessage());
                return "ERR:" + e.getMessage();
            }
        }

        /* ---------- 原生 SQLite 存储（与桌面端同结构：app_state(key,value,updated_at)） ---------- */
        private SQLiteDatabase notesDb() {
            if (mNotesDb == null || !mNotesDb.isOpen()) {
                File f = new File(getFilesDir(), "cloudcat.db");
                mNotesDb = SQLiteDatabase.openOrCreateDatabase(f, null);
                try { mNotesDb.enableWriteAheadLogging(); } catch (Exception e) { Log.w(TAG, "enable WAL failed", e); }
                mNotesDb.execSQL("CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)");
                mNotesDb.execSQL("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
            }
            return mNotesDb;
        }

        @JavascriptInterface
        public String dbGet(String key) {
            synchronized (mNotesDbLock) {
                Cursor c = null;
                try {
                    c = notesDb().rawQuery("SELECT value FROM app_state WHERE key = ?", new String[]{key});
                    if (c.moveToFirst()) return c.getString(0);
                    return null;
                } catch (Exception e) {
                    mNotesDbError = e.getClass().getSimpleName() + ": " + e.getMessage();
                    Log.e(TAG, "dbGet failed: " + key, e);
                    return null;
                } finally {
                    if (c != null) try { c.close(); } catch (Exception ignored) {}
                }
            }
        }

        @JavascriptInterface
        public boolean dbPut(String key, String value) {
            synchronized (mNotesDbLock) {
                SQLiteStatement st = null;
                try {
                    SQLiteDatabase db = notesDb();
                    st = db.compileStatement("INSERT OR REPLACE INTO app_state(key, value, updated_at) VALUES(?, ?, ?)");
                    st.bindString(1, key == null ? "" : key);
                    st.bindString(2, value == null ? "" : value);
                    st.bindLong(3, System.currentTimeMillis());
                    st.executeInsert();
                    mNotesDbError = "";
                    return true;
                } catch (Exception e) {
                    mNotesDbError = e.getClass().getSimpleName() + ": " + e.getMessage();
                    Log.e(TAG, "dbPut failed: " + key, e);
                    return false;
                } finally {
                    if (st != null) try { st.close(); } catch (Exception ignored) {}
                }
            }
        }

        @JavascriptInterface
        public boolean dbDel(String key) {
            synchronized (mNotesDbLock) {
                try {
                    notesDb().delete("app_state", "key = ?", new String[]{key});
                    return true;
                } catch (Exception e) {
                    mNotesDbError = e.getClass().getSimpleName() + ": " + e.getMessage();
                    Log.e(TAG, "dbDel failed: " + key, e);
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String dbListKeys(String prefix) {
            synchronized (mNotesDbLock) {
                Cursor c = null;
                try {
                    String pre = prefix == null ? "" : prefix;
                    JSONArray arr = new JSONArray();
                    c = notesDb().rawQuery("SELECT key FROM app_state WHERE key LIKE ?", new String[]{pre + "%"});
                    while (c.moveToNext()) {
                        String k = c.getString(0);
                        if (k != null && k.startsWith(pre)) arr.put(k.substring(pre.length()));
                    }
                    return arr.toString();
                } catch (Exception e) {
                    Log.e(TAG, "dbListKeys failed: " + prefix, e);
                    return "[]";
                } finally {
                    if (c != null) try { c.close(); } catch (Exception ignored) {}
                }
            }
        }

        @JavascriptInterface
        public String dbGetStatus() {
            synchronized (mNotesDbLock) {
                try {
                    File f = new File(getFilesDir(), "cloudcat.db");
                    SQLiteDatabase db = notesDb();
                    JSONObject o = new JSONObject();
                    o.put("ok", true);
                    o.put("dbPath", f.getAbsolutePath());
                    o.put("dbSize", f.length());
                    o.put("journalMode", db.isWriteAheadLoggingEnabled() ? "WAL" : "DELETE");
                    return o.toString();
                } catch (Exception e) {
                    Log.e(TAG, "dbGetStatus failed", e);
                    return "{\"ok\":false}";
                }
            }
        }

        @JavascriptInterface
        public boolean dbBegin() {
            synchronized (mNotesDbLock) {
                try {
                    if (!mNotesTx) {
                        notesDb().beginTransaction();
                        mNotesTx = true;
                    }
                    return true;
                } catch (Exception e) {
                    mNotesDbError = e.getClass().getSimpleName() + ": " + e.getMessage();
                    Log.e(TAG, "dbBegin failed", e);
                    return false;
                }
            }
        }

        @JavascriptInterface
        public boolean dbCommit() {
            synchronized (mNotesDbLock) {
                if (!mNotesTx) return true;
                boolean ok = true;
                try {
                    mNotesDb.setTransactionSuccessful();
                } catch (Exception e) {
                    ok = false;
                    mNotesDbError = e.getClass().getSimpleName() + ": " + e.getMessage();
                    Log.e(TAG, "dbCommit failed", e);
                } finally {
                    try { mNotesDb.endTransaction(); } catch (Exception ignored) {}
                    mNotesTx = false;
                }
                return ok;
            }
        }

        @JavascriptInterface
        public void dbRollback() {
            synchronized (mNotesDbLock) {
                if (!mNotesTx) return;
                try {
                    mNotesDb.endTransaction();
                } catch (Exception e) {
                    Log.e(TAG, "dbRollback failed", e);
                } finally {
                    mNotesTx = false;
                }
            }
        }

        @JavascriptInterface
        public String dbLastError() {
            return mNotesDbError == null ? "" : mNotesDbError;
        }

        @JavascriptInterface
        public boolean dbCompact() {
            synchronized (mNotesDbLock) {
                try {
                    notesDb().execSQL("PRAGMA wal_checkpoint(TRUNCATE)");
                    return true;
                } catch (Exception e) {
                    Log.w(TAG, "dbCompact failed", e);
                    return false;
                }
            }
        }

        /* ---------- 同步 v2：整库在线备份（VACUUM INTO，不阻塞、不破坏正在运行的数据库） ---------- */
        @JavascriptInterface
        public String dbBackup(String label) {
            synchronized (mNotesDbLock) {
                try {
                    if (mNotesTx) return "ERR:当前有未完成写事务";
                    File dir = new File(getFilesDir(), "sync-backups");
                    if (!dir.exists() && !dir.mkdirs()) return "ERR:无法创建备份目录";
                    String safe = (label == null ? "" : label).replaceAll("[^A-Za-z0-9_-]", "_");
                    if (safe.length() > 48) safe = safe.substring(0, 48);
                    if (safe.isEmpty()) safe = "backup";
                    SimpleDateFormat sf = new SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US);
                    String outName = "cloudcat-" + sf.format(new Date()) + "-" + safe + ".db";
                    File out = new File(dir, outName);
                    if (out.exists()) out.delete();
                    String pathLit = out.getAbsolutePath().replace("'", "''");
                    notesDb().execSQL("VACUUM INTO '" + pathLit + "'");
                    File[] old = dir.listFiles();
                    if (old != null && old.length > 1) {
                        Arrays.sort(old, new Comparator<File>() {
                            @Override public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
                        });
                        for (int i = 8; i < old.length; i++) {
                            if (old[i].isFile()) old[i].delete();
                        }
                    }
                    return out.getAbsolutePath();
                } catch (Throwable e) {
                    Log.e(TAG, "dbBackup failed", e);
                    return "ERR:" + e.getClass().getSimpleName() + ": " + e.getMessage();
                }
            }
        }

        /* ---------- 同步 v2：当前是否连接 Wi-Fi（OSS 自动检查只在 Wi-Fi 下触发） ---------- */
        @JavascriptInterface
        public boolean isWifiConnected() {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
                if (cm == null) return false;
                Network net = cm.getActiveNetwork();
                if (net == null) return false;
                NetworkCapabilities cap = cm.getNetworkCapabilities(net);
                return cap != null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
            } catch (Throwable e) {
                Log.w(TAG, "isWifiConnected failed", e);
                return false;
            }
        }

        /* ---------- 同步 v2：局域网 HTTP 原生请求（绕过 WebView fetch 限制并细分错误） ---------- */
        private byte[] readAllBytes(InputStream in) throws Exception {
            if (in == null) return new byte[0];
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        }

        @JavascriptInterface
        public String lanFetch(String method, String url, String body, int timeoutMs) {
            HttpURLConnection conn = null;
            try {
                URL u = new URL(url);
                conn = (HttpURLConnection) u.openConnection();
                String m = method == null ? "GET" : method.toUpperCase(Locale.ROOT);
                conn.setRequestMethod(m.equals("POST") ? "POST" : "GET");
                conn.setConnectTimeout(Math.max(1000, Math.min(timeoutMs > 0 ? Math.min(timeoutMs, 15000) : 8000, 15000)));
                conn.setReadTimeout(Math.max(2000, Math.min(timeoutMs > 0 ? timeoutMs : 45000, 180000)));
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Accept-Encoding", "identity");
                conn.setRequestProperty("Connection", "close");
                if ("POST".equals(conn.getRequestMethod())) {
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    byte[] data = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
                    conn.setFixedLengthStreamingMode(data.length);
                    OutputStream os = conn.getOutputStream();
                    try { os.write(data); os.flush(); } finally { try { os.close(); } catch (Exception ignored) {} }
                }
                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    byte[] bytes = readAllBytes(conn.getInputStream());
                    return new String(bytes, StandardCharsets.UTF_8);
                }
                byte[] errBytes = new byte[0];
                try { errBytes = readAllBytes(conn.getErrorStream()); } catch (Exception ignored) {}
                String msg = new String(errBytes, StandardCharsets.UTF_8).trim();
                if (msg.length() > 300) msg = msg.substring(0, 300);
                if (msg.startsWith("{")) {
                    try { msg = new JSONObject(msg).optString("error", msg); } catch (Exception ignored) {}
                }
                if (msg.isEmpty()) msg = "HTTP " + code;
                return "@@HTTP_ERR@@" + code + "@@" + msg.replace("\n", " ").replace("@@", " ");
            } catch (Throwable e) {
                String kind = "network";
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) { kind = "timeout"; msg = "连接超时"; }
                else if (e instanceof ConnectException) { kind = "refused"; msg = "连接被拒绝（电脑端同步服务可能未运行，或不在同一 Wi-Fi）"; }
                else if (e instanceof NoRouteToHostException) { kind = "noroute"; msg = "无路由到电脑（请检查是否同一局域网）"; }
                else if (e instanceof UnknownHostException) { kind = "unknownhost"; msg = "无法解析地址"; }
                else if (e instanceof java.net.SocketException) { kind = "socket"; msg = "网络不可达：" + msg; }
                Log.w(TAG, "lanFetch failed " + kind + ": " + url, e);
                return "@@HTTP_ERR@@0@@" + kind + ":" + msg.replace("\n", " ").replace("@@", " ");
            } finally {
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        /* ---------- 同步 v2：阿里云 OSS V1 GET（原生签名 + gzip 自动解压） ---------- */
        private String encodeOssPath(String key) throws Exception {
            String[] parts = (key == null ? "" : key).split("/", -1);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < parts.length; i++) {
                if (i > 0) sb.append('/');
                // URLEncoder 会把空格编成 +，在路径里需要换回 %20
                String enc = URLEncoder.encode(parts[i], "UTF-8")
                        .replace("+", "%20").replace("*", "%2A").replace("%7E", "~");
                sb.append(enc);
            }
            return sb.toString();
        }

        @JavascriptInterface
        public String ossGet(String endpoint, String bucket, String key, String ak, String sk, int timeoutMs) {
            HttpURLConnection conn = null;
            try {
                String ep = endpoint == null ? "" : endpoint.trim();
                if (ep.isEmpty()) return "@@OSS_ERR@@0@@Endpoint 为空";
                if (!ep.startsWith("http://") && !ep.startsWith("https://")) ep = "https://" + ep;
                while (ep.endsWith("/")) ep = ep.substring(0, ep.length() - 1);
                URL epUrl = new URL(ep);
                String host = epUrl.getHost();
                int port = epUrl.getPort();
                String scheme = epUrl.getProtocol();
                // 与桌面端 object_url 保持一致：真实 OSS 一律 virtual-host（bucket.endpoint），
                // 仅本机/内网代理（http 或 localhost/内网 IP）走 path-style。
                boolean pathStyle = "http".equalsIgnoreCase(scheme) || "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "::1".equals(host) || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("172.");
                String b = bucket == null ? "" : bucket.trim();
                String k = key == null ? "" : key;
                String encodedKey = encodeOssPath(k);
                String portPart = port > 0 ? (":" + port) : "";
                String fullUrl;
                if (pathStyle) fullUrl = scheme + "://" + host + portPart + "/" + encodeOssPath(b) + "/" + encodedKey;
                else fullUrl = scheme + "://" + b + "." + host + portPart + "/" + encodedKey;
                URL u = new URL(fullUrl);
                conn = (HttpURLConnection) u.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(Math.max(5000, Math.min(timeoutMs > 0 ? timeoutMs : 60000, 180000)));
                conn.setUseCaches(false);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Accept-Encoding", "identity");
                SimpleDateFormat df = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US);
                df.setTimeZone(TimeZone.getTimeZone("GMT"));
                String date = df.format(new Date());
                String resource = "/" + b + "/" + k;
                String toSign = "GET\n\n\n" + date + "\n" + resource;
                Mac mac = Mac.getInstance("HmacSHA1");
                mac.init(new SecretKeySpec((sk == null ? "" : sk).getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
                String sig = Base64.encodeToString(mac.doFinal(toSign.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
                conn.setRequestProperty("Host", u.getHost() + (u.getPort() > 0 ? (":" + u.getPort()) : ""));
                conn.setRequestProperty("Date", date);
                conn.setRequestProperty("Authorization", "OSS " + (ak == null ? "" : ak.trim()) + ":" + sig);
                conn.setRequestProperty("Connection", "close");
                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    byte[] raw = readAllBytes(conn.getInputStream());
                    byte[] data = raw;
                    if (raw.length >= 2 && (raw[0] & 0xff) == 0x1f && (raw[1] & 0xff) == 0x8b) {
                        GZIPInputStream gz = new GZIPInputStream(new java.io.ByteArrayInputStream(raw));
                        try { data = readAllBytes(gz); } finally { try { gz.close(); } catch (Exception ignored) {} }
                    }
                    return new String(data, StandardCharsets.UTF_8);
                }
                byte[] errBytes = new byte[0];
                try { errBytes = readAllBytes(conn.getErrorStream()); } catch (Exception ignored) {}
                String msg = new String(errBytes, StandardCharsets.UTF_8).trim();
                if (msg.length() > 400) msg = msg.substring(0, 400);
                if (msg.isEmpty()) msg = "OSS HTTP " + code;
                return "@@OSS_ERR@@" + code + "@@" + msg.replace("\n", " ").replace("@@", " ");
            } catch (Throwable e) {
                Log.w(TAG, "ossGet failed: " + key, e);
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) msg = "OSS 请求超时";
                else if (e instanceof UnknownHostException) msg = "无法解析 OSS Endpoint 域名";
                return "@@OSS_ERR@@0@@" + msg.replace("\n", " ").replace("@@", " ");
            } finally {
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        /* 异步 OSS GET：网络请求放到后台线程，避免拉取/下拉刷新时阻塞 WebView 交互 */
        @JavascriptInterface
        public void ossGetAsync(final String endpoint, final String bucket, final String key, final String ak, final String sk, final int timeoutMs, final String reqId) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    final String res = ossGet(endpoint, bucket, key, ak, sk, timeoutMs);
                    final WebView webView = mWebView;
                    if (webView == null) return;
                    final String id = reqId == null ? "" : reqId;
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                String js = "(function(){try{if(window.__mOssGetResult)window.__mOssGetResult("
                                        + JSONObject.quote(id) + "," + JSONObject.quote(res == null ? "" : res) + ");}catch(e){}})()";
                                webView.evaluateJavascript(js, null);
                            } catch (Exception ignored) {}
                        }
                    });
                }
            }, "yunmao-oss-get").start();
        }

        /* ---------- 同步 v2 内存安全传输：OSS 大响应分块回传 + 快照按清单差异筛选 ---------- */
        private HttpURLConnection openOssGet(String endpoint, String bucket, String key, String ak, String sk, int timeoutMs) throws Exception {
            String ep = endpoint == null ? "" : endpoint.trim();
            if (ep.isEmpty()) throw new IllegalArgumentException("Endpoint 为空");
            if (!ep.startsWith("http://") && !ep.startsWith("https://")) ep = "https://" + ep;
            while (ep.endsWith("/")) ep = ep.substring(0, ep.length() - 1);
            URL epUrl = new URL(ep);
            String host = epUrl.getHost();
            int port = epUrl.getPort();
            String scheme = epUrl.getProtocol();
            boolean pathStyle = "http".equalsIgnoreCase(scheme) || "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "::1".equals(host) || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("172.");
            String b = bucket == null ? "" : bucket.trim();
            String k = key == null ? "" : key;
            String encodedKey = encodeOssPath(k);
            String portPart = port > 0 ? (":" + port) : "";
            String fullUrl;
            if (pathStyle) fullUrl = scheme + "://" + host + portPart + "/" + encodeOssPath(b) + "/" + encodedKey;
            else fullUrl = scheme + "://" + b + "." + host + portPart + "/" + encodedKey;
            URL u = new URL(fullUrl);
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(Math.max(5000, Math.min(timeoutMs > 0 ? timeoutMs : 60000, 300000)));
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Accept-Encoding", "identity");
            SimpleDateFormat df = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US);
            df.setTimeZone(TimeZone.getTimeZone("GMT"));
            String date = df.format(new Date());
            String resource = "/" + b + "/" + k;
            String toSign = "GET\n\n\n" + date + "\n" + resource;
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec((sk == null ? "" : sk).getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
            String sig = Base64.encodeToString(mac.doFinal(toSign.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            conn.setRequestProperty("Host", u.getHost() + (u.getPort() > 0 ? (":" + u.getPort()) : ""));
            conn.setRequestProperty("Date", date);
            conn.setRequestProperty("Authorization", "OSS " + (ak == null ? "" : ak.trim()) + ":" + sig);
            conn.setRequestProperty("Connection", "close");
            return conn;
        }

        private String ossErrorText(HttpURLConnection conn, int code) {
            try {
                byte[] errBytes = readAllBytes(conn.getErrorStream());
                String msg = new String(errBytes, StandardCharsets.UTF_8).trim();
                if (msg.length() > 400) msg = msg.substring(0, 400);
                if (!msg.isEmpty()) return "OSS 返回 " + code + "：" + msg.replace("\n", " ").replace("@@", " ");
            } catch (Exception ignored) {}
            return "OSS 返回 " + code;
        }

        private void emitOssChunk(final String reqId, final String chunk, final boolean last, final String err) {
            final WebView webView = mWebView;
            if (webView == null) return;
            final String id = reqId == null ? "" : reqId;
            final String text = chunk == null ? "" : chunk;
            final String error = err == null ? "" : err;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    WebView w = mWebView;
                    if (w == null) return;
                    try {
                        String js = "(function(){try{if(window.__mOssGetChunk)window.__mOssGetChunk("
                                + JSONObject.quote(id) + "," + JSONObject.quote(text) + ","
                                + (last ? "true" : "false") + "," + JSONObject.quote(error) + ");}catch(e){}})()";
                        w.evaluateJavascript(js, null);
                    } catch (Exception ignored) {}
                }
            });
        }

        private void emitOssTextChunks(final String reqId, String text) {
            if (text == null) text = "";
            final int step = 100000;
            for (int i = 0; i < text.length(); i += step) {
                emitOssChunk(reqId, text.substring(i, Math.min(text.length(), i + step)), false, "");
            }
        }

        private InputStream openOssBodyStream(HttpURLConnection conn) throws Exception {
            InputStream in = new BufferedInputStream(conn.getInputStream(), 65536);
            in.mark(2);
            int b0 = in.read();
            int b1 = in.read();
            if (b0 == 0x1f && b1 == 0x8b) {
                in.reset();
                return new GZIPInputStream(in, 65536);
            }
            if (b0 >= 0) in.reset();
            return in;
        }

        @JavascriptInterface
        public void ossGetChunkedAsync(final String endpoint, final String bucket, final String key, final String ak, final String sk, final int timeoutMs, final String reqId) {
            new Thread(new Runnable() {
                @Override public void run() { streamOssGet(endpoint, bucket, key, ak, sk, timeoutMs, reqId); }
            }, "yunmao-oss-get-chunked").start();
        }

        private void streamOssGet(String endpoint, String bucket, String key, String ak, String sk, int timeoutMs, String reqId) {
            HttpURLConnection conn = null;
            InputStreamReader reader = null;
            try {
                conn = openOssGet(endpoint, bucket, key, ak, sk, timeoutMs);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) { emitOssChunk(reqId, "", true, ossErrorText(conn, code)); return; }
                reader = new InputStreamReader(openOssBodyStream(conn), StandardCharsets.UTF_8);
                char[] buf = new char[32768];
                StringBuilder sb = new StringBuilder(131072);
                int n;
                while ((n = reader.read(buf)) != -1) {
                    if (n <= 0) continue;
                    sb.append(buf, 0, n);
                    if (sb.length() >= 100000) {
                        emitOssTextChunks(reqId, sb.toString());
                        sb.setLength(0);
                    }
                }
                if (sb.length() > 0) emitOssChunk(reqId, sb.toString(), false, "");
                emitOssChunk(reqId, "", true, "");
            } catch (Throwable e) {
                Log.w(TAG, "streamOssGet failed: " + key, e);
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) msg = "OSS 请求超时";
                else if (e instanceof UnknownHostException) msg = "无法解析 OSS Endpoint 域名";
                emitOssChunk(reqId, "", true, msg.replace("\n", " ").replace("@@", " "));
            } finally {
                if (reader != null) try { reader.close(); } catch (Exception ignored) {}
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void ossGetSnapshotFilteredAsync(final String endpoint, final String bucket, final String key, final String ak, final String sk, final int timeoutMs, final String reqId, final String neededJson) {
            new Thread(new Runnable() {
                @Override public void run() { streamOssSnapshotFiltered(endpoint, bucket, key, ak, sk, timeoutMs, reqId, neededJson); }
            }, "yunmao-oss-snapshot").start();
        }

        private Object readJsonValue(JsonReader r) throws IOException, org.json.JSONException {
            JsonToken t = r.peek();
            switch (t) {
                case BEGIN_OBJECT: {
                    JSONObject o = new JSONObject();
                    r.beginObject();
                    while (r.hasNext()) { String name = r.nextName(); o.put(name, readJsonValue(r)); }
                    r.endObject();
                    return o;
                }
                case BEGIN_ARRAY: {
                    JSONArray a = new JSONArray();
                    r.beginArray();
                    while (r.hasNext()) a.put(readJsonValue(r));
                    r.endArray();
                    return a;
                }
                case STRING: return r.nextString();
                case NUMBER: {
                    String raw = r.nextString();
                    try {
                        if (raw.indexOf('.') < 0 && raw.indexOf('e') < 0 && raw.indexOf('E') < 0) return Long.parseLong(raw);
                    } catch (Exception ignored) {}
                    return Double.parseDouble(raw);
                }
                case BOOLEAN: return r.nextBoolean();
                case NULL: r.nextNull(); return JSONObject.NULL;
                default: r.skipValue(); return JSONObject.NULL;
            }
        }

        private void streamOssSnapshotFiltered(String endpoint, String bucket, String key, String ak, String sk, int timeoutMs, String reqId, String neededJson) {
            HttpURLConnection conn = null;
            JsonReader jr = null;
            try {
                HashSet<String> needed = new HashSet<>();
                try {
                    JSONObject nm = new JSONObject(neededJson == null || neededJson.isEmpty() ? "{}" : neededJson);
                    Iterator<String> it = nm.keys();
                    while (it.hasNext()) needed.add(it.next());
                } catch (Throwable ignored) {}
                conn = openOssGet(endpoint, bucket, key, ak, sk, timeoutMs);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) { emitOssChunk(reqId, "", true, ossErrorText(conn, code)); return; }
                jr = new JsonReader(new InputStreamReader(openOssBodyStream(conn), StandardCharsets.UTF_8));
                boolean wroteArray = false;
                int emitted = 0;
                if (jr.peek() == JsonToken.BEGIN_OBJECT) {
                    jr.beginObject();
                    while (jr.hasNext()) {
                        String name = jr.nextName();
                        if (!"changes".equals(name) || jr.peek() != JsonToken.BEGIN_ARRAY) { jr.skipValue(); continue; }
                        jr.beginArray();
                        emitOssChunk(reqId, "[", false, "");
                        wroteArray = true;
                        boolean first = true;
                        while (jr.hasNext()) {
                            if (jr.peek() != JsonToken.BEGIN_OBJECT) { jr.skipValue(); continue; }
                            Object val = readJsonValue(jr);
                            if (!(val instanceof JSONObject)) continue;
                            JSONObject ch = (JSONObject) val;
                            String type = ch.optString("type", "");
                            Object idv = ch.opt("id");
                            String id = idv == null || idv == JSONObject.NULL ? "" : String.valueOf(idv);
                            if (type.isEmpty() || id.isEmpty()) continue;
                            if (!needed.contains(type + ":" + id)) continue;
                            JSONObject out = new JSONObject();
                            out.put("type", type);
                            out.put("id", id);
                            out.put("data", ch.opt("data") == null ? JSONObject.NULL : ch.opt("data"));
                            if (!first) emitOssChunk(reqId, ",", false, "");
                            emitOssTextChunks(reqId, out.toString());
                            first = false;
                            emitted++;
                        }
                        jr.endArray();
                        emitOssChunk(reqId, "]", false, "");
                    }
                    jr.endObject();
                }
                if (!wroteArray) emitOssChunk(reqId, "[]", false, "");
                emitOssChunk(reqId, "", true, "");
                Log.i(TAG, "snapshot filtered emitted=" + emitted + " needed=" + needed.size());
            } catch (Throwable e) {
                Log.w(TAG, "streamOssSnapshotFiltered failed: " + key, e);
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) msg = "OSS 请求超时";
                else if (e instanceof UnknownHostException) msg = "无法解析 OSS Endpoint 域名";
                emitOssChunk(reqId, "", true, msg.replace("\n", " ").replace("@@", " "));
            } finally {
                if (jr != null) try { jr.close(); } catch (Exception ignored) {}
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        /* ---------- Web 页面包热更新：查询当前页面包、健康确认、下载 zip 并切换 ---------- */
        @JavascriptInterface
        public String getWebBundleInfo() {
            try { return activeWebBundleInfo(); } catch (Throwable t) { return ""; }
        }

        @JavascriptInterface
        public String notifyWebReady() {
            try { confirmHotWebReady(); } catch (Throwable t) {}
            try { return activeWebBundleInfo(); } catch (Throwable t) { return ""; }
        }

        @JavascriptInterface
        public void reloadWebApp(final String prefsJson) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() { activateHotWebAndReload(prefsJson); }
            });
        }

        @JavascriptInterface
        public String takeWebPrefs() {
            try { return takeWebPrefsImport(); } catch (Throwable t) { return ""; }
        }

        private void deliverWebUpdateResult(final boolean ok, final String message) {
            final WebView webView = mWebView;
            if (webView == null) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        String js = "(function(){try{if(window.__mWebUpdateDownloadResult)window.__mWebUpdateDownloadResult("
                                + (ok ? "true" : "false") + "," + JSONObject.quote(message == null ? "" : message) + ");}catch(e){}})()";
                        webView.evaluateJavascript(js, null);
                    } catch (Exception ignored) {}
                }
            });
        }

        private String downloadWebUpdateSync(String endpoint, String bucket, String key, String ak, String sk, String expectedSha, int timeoutMs) {
            HttpURLConnection conn = null;
            File tmp = null;
            try {
                String ep = endpoint == null ? "" : endpoint.trim();
                if (ep.isEmpty()) return "@@ERR@@Endpoint 为空";
                if (!ep.startsWith("http://") && !ep.startsWith("https://")) ep = "https://" + ep;
                while (ep.endsWith("/")) ep = ep.substring(0, ep.length() - 1);
                URL epUrl = new URL(ep);
                String host = epUrl.getHost();
                int port = epUrl.getPort();
                String scheme = epUrl.getProtocol();
                boolean pathStyle = "http".equalsIgnoreCase(scheme) || "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "::1".equals(host) || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("172.");
                String b = bucket == null ? "" : bucket.trim();
                String k = key == null ? "" : key;
                String encodedKey = encodeOssPath(k);
                String portPart = port > 0 ? (":" + port) : "";
                String fullUrl;
                if (pathStyle) fullUrl = scheme + "://" + host + portPart + "/" + encodeOssPath(b) + "/" + encodedKey;
                else fullUrl = scheme + "://" + b + "." + host + portPart + "/" + encodedKey;
                URL u = new URL(fullUrl);
                conn = (HttpURLConnection) u.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(Math.max(10000, Math.min(timeoutMs > 0 ? timeoutMs : 180000, 300000)));
                conn.setUseCaches(false);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Accept-Encoding", "identity");
                SimpleDateFormat df = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US);
                df.setTimeZone(TimeZone.getTimeZone("GMT"));
                String date = df.format(new Date());
                String resource = "/" + b + "/" + k;
                String toSign = "GET\n\n\n" + date + "\n" + resource;
                Mac mac = Mac.getInstance("HmacSHA1");
                mac.init(new SecretKeySpec((sk == null ? "" : sk).getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
                String sig = Base64.encodeToString(mac.doFinal(toSign.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
                conn.setRequestProperty("Host", u.getHost() + (u.getPort() > 0 ? (":" + u.getPort()) : ""));
                conn.setRequestProperty("Date", date);
                conn.setRequestProperty("Authorization", "OSS " + (ak == null ? "" : ak.trim()) + ":" + sig);
                conn.setRequestProperty("Connection", "close");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    String msg = "OSS HTTP " + code;
                    try {
                        byte[] eb = readAllBytes(conn.getErrorStream());
                        String em = new String(eb, StandardCharsets.UTF_8).trim();
                        if (!em.isEmpty()) msg = "OSS HTTP " + code + "：" + (em.length() > 160 ? em.substring(0, 160) : em);
                    } catch (Exception ignored) {}
                    return "@@ERR@@" + msg.replace("\n", " ");
                }
                long total = conn.getContentLengthLong();
                File dir = hotWebRoot();
                if (!dir.exists() && !dir.mkdirs()) return "@@ERR@@无法创建页面包目录";
                tmp = new File(dir, "download.zip.tmp");
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                InputStream in = conn.getInputStream();
                FileOutputStream out = new FileOutputStream(tmp);
                long done = 0;
                int lastPct = -1;
                try {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        md.update(buf, 0, n);
                        done += n;
                        if (done > 200L * 1024 * 1024) throw new IllegalStateException("页面包过大");
                        if (total > 0) {
                            int pct = (int) Math.min(99, done * 100 / total);
                            if (pct >= lastPct + 8) { lastPct = pct; deliverUpdateProgress(pct); }
                        }
                    }
                    out.flush();
                } finally {
                    try { out.close(); } catch (Exception ignored) {}
                    try { in.close(); } catch (Exception ignored) {}
                }
                if (done < 20 * 1024) {
                    try { tmp.delete(); } catch (Exception ignored) {}
                    return "@@ERR@@页面包下载不完整";
                }
                String shaExp = expectedSha == null ? "" : expectedSha.trim().toLowerCase(Locale.US);
                if (!shaExp.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    for (byte x : md.digest()) sb.append(String.format(Locale.US, "%02x", x & 0xff));
                    if (!shaExp.equals(sb.toString())) {
                        try { tmp.delete(); } catch (Exception ignored) {}
                        return "@@ERR@@页面包校验失败，请重试";
                    }
                }
                File zip = new File(dir, "download.zip");
                if (zip.exists()) zip.delete();
                if (!tmp.renameTo(zip)) {
                    try { tmp.delete(); } catch (Exception ignored) {}
                    return "@@ERR@@页面包保存失败";
                }
                tmp = null;
                deliverUpdateProgress(100);
                return "@@OK@@" + zip.getAbsolutePath();
            } catch (Throwable e) {
                if (tmp != null) { try { tmp.delete(); } catch (Exception ignored) {} }
                Log.w(TAG, "downloadWebUpdate failed: " + key, e);
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) msg = "下载超时";
                else if (e instanceof UnknownHostException) msg = "无法解析 OSS Endpoint 域名";
                return "@@ERR@@" + msg.replace("\n", " ");
            } finally {
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void downloadWebUpdate(final String endpoint, final String bucket, final String key, final String ak, final String sk, final String sha256, final int timeoutMs, final String versionName, final int webCode) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    String dl = downloadWebUpdateSync(endpoint, bucket, key, ak, sk, sha256, timeoutMs);
                    if (dl == null || !dl.startsWith("@@OK@@")) {
                        deliverWebUpdateResult(false, dl != null && dl.startsWith("@@ERR@@") ? dl.substring(7) : "下载失败");
                        return;
                    }
                    String inst = installWebBundleZip(new File(dl.substring(6)), versionName, webCode, sha256);
                    if (inst != null && inst.startsWith("@@OK@@")) deliverWebUpdateResult(true, inst.substring(6));
                    else deliverWebUpdateResult(false, inst != null && inst.startsWith("@@ERR@@") ? inst.substring(7) : "页面包安装失败");
                }
            }, "yunmao-web-update").start();
        }

        /* ---------- 开源版：从 GitHub Release 检查更新，下载页面包 / APK（不依赖 OSS 配置） ---------- */

        /** 发起 GET 并跟随最多 5 次重定向（GitHub Release 资产会 302 到对象存储） */
        private HttpURLConnection openGetFollowingRedirects(String rawUrl, int timeoutMs) throws Exception {
            String cur = rawUrl == null ? "" : rawUrl.trim();
            if (!cur.startsWith("https://") && !cur.startsWith("http://")) {
                throw new IllegalArgumentException("下载地址无效");
            }
            for (int i = 0; i < 6; i++) {
                URL u = new URL(cur);
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                c.setRequestMethod("GET");
                c.setConnectTimeout(15000);
                c.setReadTimeout(Math.max(10000, Math.min(timeoutMs > 0 ? timeoutMs : 60000, 600000)));
                c.setUseCaches(false);
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("Accept-Encoding", "identity");
                c.setRequestProperty("User-Agent", "CloudCat-Notes-Android");
                int code = c.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null || loc.trim().isEmpty()) throw new IllegalStateException("重定向地址为空");
                    loc = loc.trim();
                    if (loc.startsWith("/")) {
                        URL base = new URL(cur);
                        loc = base.getProtocol() + "://" + base.getHost() + (base.getPort() > 0 ? (":" + base.getPort()) : "") + loc;
                    }
                    cur = loc;
                    continue;
                }
                return c;
            }
            throw new IllegalStateException("重定向次数过多");
        }

        /** 读取文本资源（GitHub API JSON），失败返回 @@ERR@@原因 */
        @JavascriptInterface
        public String githubGetText(final String url, final int timeoutMs) {
            HttpURLConnection conn = null;
            try {
                conn = openGetFollowingRedirects(url, timeoutMs);
                int code = conn.getResponseCode();
                InputStream in = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                String body = "";
                if (in != null) {
                    try { body = new String(readAllBytes(in), StandardCharsets.UTF_8); }
                    finally { try { in.close(); } catch (Exception ignored) {} }
                }
                if (code >= 200 && code < 300) return body;
                if (code == 403 && body.toLowerCase(Locale.US).contains("rate limit")) return "@@ERR@@GitHub 请求过于频繁，请稍后再试";
                if (code == 404) return "@@ERR@@尚未发布新版本";
                return "@@ERR@@GitHub HTTP " + code;
            } catch (Throwable e) {
                Log.w(TAG, "githubGetText failed", e);
                String m = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) m = "连接超时";
                else if (e instanceof UnknownHostException) m = "无法连接 GitHub，请检查网络";
                return "@@ERR@@" + m.replace("\n", " ");
            } finally {
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        /** 下载 GitHub Release 资产到 dst（先写 .tmp，校验大小与可选 SHA-256 后替换），带进度回调 */
        private String downloadGithubFileSync(final String url, final String expectedSha, final int timeoutMs, final File dst, final long minBytes, final String incompleteMsg, final String shaErrMsg) {
            HttpURLConnection conn = null;
            File tmp = null;
            try {
                conn = openGetFollowingRedirects(url, timeoutMs);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) return "@@ERR@@下载失败（HTTP " + code + "）";
                long total = conn.getContentLengthLong();
                File dir = dst.getParentFile();
                if (dir != null && !dir.exists() && !dir.mkdirs()) return "@@ERR@@无法创建下载目录";
                tmp = new File(dir, dst.getName() + ".tmp");
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                InputStream in = conn.getInputStream();
                FileOutputStream out = new FileOutputStream(tmp);
                long done = 0;
                int lastPct = -1;
                try {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        md.update(buf, 0, n);
                        done += n;
                        if (done > 300L * 1024 * 1024) throw new IllegalStateException("下载文件过大");
                        if (total > 0) {
                            int pct = (int) Math.min(99, done * 100 / total);
                            if (pct >= lastPct + 8) { lastPct = pct; deliverUpdateProgress(pct); }
                        }
                    }
                    out.flush();
                } finally {
                    try { out.close(); } catch (Exception ignored) {}
                    try { in.close(); } catch (Exception ignored) {}
                }
                if (done < minBytes) {
                    try { tmp.delete(); } catch (Exception ignored) {}
                    return "@@ERR@@" + incompleteMsg;
                }
                String shaExp = expectedSha == null ? "" : expectedSha.trim().toLowerCase(Locale.US);
                if (!shaExp.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    for (byte x : md.digest()) sb.append(String.format(Locale.US, "%02x", x & 0xff));
                    if (!shaExp.equals(sb.toString())) {
                        try { tmp.delete(); } catch (Exception ignored) {}
                        return "@@ERR@@" + shaErrMsg;
                    }
                }
                if (dst.exists()) dst.delete();
                if (!tmp.renameTo(dst)) {
                    try { tmp.delete(); } catch (Exception ignored) {}
                    return "@@ERR@@保存下载文件失败";
                }
                tmp = null;
                deliverUpdateProgress(100);
                return "@@OK@@" + dst.getAbsolutePath();
            } catch (Throwable e) {
                if (tmp != null) { try { tmp.delete(); } catch (Exception ignored) {} }
                Log.w(TAG, "downloadGithubFile failed: " + url, e);
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) msg = "下载超时";
                else if (e instanceof UnknownHostException) msg = "无法连接 GitHub，请检查网络";
                return "@@ERR@@" + msg.replace("\n", " ");
            } finally {
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void downloadWebUpdateFromUrl(final String url, final String sha256, final int timeoutMs, final String versionName, final int webCode) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    File dir = hotWebRoot();
                    if (!dir.exists() && !dir.mkdirs()) { deliverWebUpdateResult(false, "无法创建页面包目录"); return; }
                    String dl = downloadGithubFileSync(url, sha256, timeoutMs, new File(dir, "download.zip"), 20L * 1024, "页面包下载不完整", "页面包校验失败，请重试");
                    if (dl == null || !dl.startsWith("@@OK@@")) {
                        deliverWebUpdateResult(false, dl != null && dl.startsWith("@@ERR@@") ? dl.substring(7) : "下载失败");
                        return;
                    }
                    String inst = installWebBundleZip(new File(dl.substring(6)), versionName, webCode, sha256);
                    if (inst != null && inst.startsWith("@@OK@@")) deliverWebUpdateResult(true, inst.substring(6));
                    else deliverWebUpdateResult(false, inst != null && inst.startsWith("@@ERR@@") ? inst.substring(7) : "页面包安装失败");
                }
            }, "yunmao-web-update").start();
        }

        @JavascriptInterface
        public void downloadApkUpdateFromUrl(final String url, final String sha256, final int timeoutMs) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    File dst = UpdateFileProvider.updateApkFile(MainActivity.this);
                    String res = downloadGithubFileSync(url, sha256, timeoutMs, dst, 100L * 1024, "下载的安装包不完整", "安装包校验失败，请重试");
                    if (res != null && res.startsWith("@@OK@@")) deliverUpdateDownloadResult(true, res.substring(6));
                    else deliverUpdateDownloadResult(false, res != null && res.startsWith("@@ERR@@") ? res.substring(7) : "下载失败");
                }
            }, "yunmao-update-download").start();
        }

        /* ---------- App 内更新：版本信息、从 OSS 下载 APK、交给系统安装器覆盖安装 ---------- */
        @JavascriptInterface
        public String getAppVersionInfo() {
            try {
                PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
                long code = (Build.VERSION.SDK_INT >= 28) ? pi.getLongVersionCode() : pi.versionCode;
                return (pi.versionName == null ? "" : pi.versionName) + "|" + code;
            } catch (Throwable t) {
                return "" + "|0";
            }
        }

        private void deliverUpdateProgress(final int percent) {
            final WebView webView = mWebView;
            if (webView == null) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        webView.evaluateJavascript("(function(){try{if(window.__mUpdateProgress)window.__mUpdateProgress(" + percent + ");}catch(e){}})()", null);
                    } catch (Exception ignored) {}
                }
            });
        }

        private void deliverUpdateDownloadResult(final boolean ok, final String message) {
            final WebView webView = mWebView;
            if (webView == null) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        String js = "(function(){try{if(window.__mUpdateDownloadResult)window.__mUpdateDownloadResult("
                                + (ok ? "true" : "false") + "," + JSONObject.quote(message == null ? "" : message) + ");}catch(e){}})()";
                        webView.evaluateJavascript(js, null);
                    } catch (Exception ignored) {}
                }
            });
        }

        private String downloadOssUpdateSync(String endpoint, String bucket, String key, String ak, String sk, String expectedSha, int timeoutMs) {
            HttpURLConnection conn = null;
            File tmp = null;
            try {
                String ep = endpoint == null ? "" : endpoint.trim();
                if (ep.isEmpty()) return "@@ERR@@Endpoint 为空";
                if (!ep.startsWith("http://") && !ep.startsWith("https://")) ep = "https://" + ep;
                while (ep.endsWith("/")) ep = ep.substring(0, ep.length() - 1);
                URL epUrl = new URL(ep);
                String host = epUrl.getHost();
                int port = epUrl.getPort();
                String scheme = epUrl.getProtocol();
                boolean pathStyle = "http".equalsIgnoreCase(scheme) || "localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host) || "::1".equals(host) || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("172.");
                String b = bucket == null ? "" : bucket.trim();
                String k = key == null ? "" : key;
                String encodedKey = encodeOssPath(k);
                String portPart = port > 0 ? (":" + port) : "";
                String fullUrl;
                if (pathStyle) fullUrl = scheme + "://" + host + portPart + "/" + encodeOssPath(b) + "/" + encodedKey;
                else fullUrl = scheme + "://" + b + "." + host + portPart + "/" + encodedKey;
                URL u = new URL(fullUrl);
                conn = (HttpURLConnection) u.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(Math.max(10000, Math.min(timeoutMs > 0 ? timeoutMs : 300000, 600000)));
                conn.setUseCaches(false);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Accept-Encoding", "identity");
                SimpleDateFormat df = new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US);
                df.setTimeZone(TimeZone.getTimeZone("GMT"));
                String date = df.format(new Date());
                String resource = "/" + b + "/" + k;
                String toSign = "GET\n\n\n" + date + "\n" + resource;
                Mac mac = Mac.getInstance("HmacSHA1");
                mac.init(new SecretKeySpec((sk == null ? "" : sk).getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
                String sig = Base64.encodeToString(mac.doFinal(toSign.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
                conn.setRequestProperty("Host", u.getHost() + (u.getPort() > 0 ? (":" + u.getPort()) : ""));
                conn.setRequestProperty("Date", date);
                conn.setRequestProperty("Authorization", "OSS " + (ak == null ? "" : ak.trim()) + ":" + sig);
                conn.setRequestProperty("Connection", "close");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    String msg = "OSS HTTP " + code;
                    try {
                        byte[] eb = readAllBytes(conn.getErrorStream());
                        String em = new String(eb, StandardCharsets.UTF_8).trim();
                        if (!em.isEmpty()) msg = "OSS HTTP " + code + "：" + (em.length() > 160 ? em.substring(0, 160) : em);
                    } catch (Exception ignored) {}
                    return "@@ERR@@" + msg.replace("\n", " ");
                }
                long total = conn.getContentLengthLong();
                File dir = UpdateFileProvider.updateDir(MainActivity.this);
                tmp = new File(dir, UpdateFileProvider.APK_NAME + ".tmp");
                File dst = UpdateFileProvider.updateApkFile(MainActivity.this);
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                InputStream in = conn.getInputStream();
                FileOutputStream out = new FileOutputStream(tmp);
                long done = 0;
                int lastPct = -1;
                try {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        md.update(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) Math.min(99, done * 100 / total);
                            if (pct >= lastPct + 8) { lastPct = pct; deliverUpdateProgress(pct); }
                        }
                    }
                    out.flush();
                } finally {
                    try { out.close(); } catch (Exception ignored) {}
                    try { in.close(); } catch (Exception ignored) {}
                }
                if (done < 100 * 1024) {
                    try { tmp.delete(); } catch (Exception ignored) {}
                    return "@@ERR@@下载的安装包不完整";
                }
                String shaExp = expectedSha == null ? "" : expectedSha.trim().toLowerCase(Locale.US);
                if (!shaExp.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    for (byte x : md.digest()) sb.append(String.format(Locale.US, "%02x", x & 0xff));
                    if (!shaExp.equals(sb.toString())) {
                        try { tmp.delete(); } catch (Exception ignored) {}
                        return "@@ERR@@安装包校验失败，请重试";
                    }
                }
                if (dst.exists()) dst.delete();
                if (!tmp.renameTo(dst)) {
                    try { tmp.delete(); } catch (Exception ignored) {}
                    return "@@ERR@@更新包保存失败";
                }
                deliverUpdateProgress(100);
                return "@@OK@@" + done;
            } catch (Throwable e) {
                if (tmp != null) { try { tmp.delete(); } catch (Exception ignored) {} }
                Log.w(TAG, "downloadOssUpdate failed: " + key, e);
                String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
                if (e instanceof SocketTimeoutException) msg = "下载超时";
                else if (e instanceof UnknownHostException) msg = "无法解析 OSS Endpoint 域名";
                return "@@ERR@@" + msg.replace("\n", " ");
            } finally {
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void downloadOssUpdate(final String endpoint, final String bucket, final String key, final String ak, final String sk, final String sha256, final int timeoutMs) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    String res = downloadOssUpdateSync(endpoint, bucket, key, ak, sk, sha256, timeoutMs);
                    if (res != null && res.startsWith("@@OK@@")) deliverUpdateDownloadResult(true, res.substring(6));
                    else deliverUpdateDownloadResult(false, res != null && res.startsWith("@@ERR@@") ? res.substring(7) : "下载失败");
                }
            }, "yunmao-update-download").start();
        }

        @JavascriptInterface
        public String installUpdateApk() {
            File f = UpdateFileProvider.updateApkFile(MainActivity.this);
            if (!f.exists()) return "missing";
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                mPendingUpdateInstall = true;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent it = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(it);
                        } catch (Throwable e) {
                            Log.w(TAG, "open install permission settings failed", e);
                        }
                    }
                });
                return "permission";
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() { launchUpdateInstaller(); }
            });
            return "ok";
        }

        private String saveBytes(String filename, String mime, byte[] bytes) throws Exception {
            String safe = sanitizeFilename(filename);
            String m = (mime == null || mime.trim().isEmpty()) ? "application/octet-stream" : mime.trim();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                cv.put(MediaStore.Downloads.MIME_TYPE, m);
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/云猫笔记");
                cv.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) throw new IllegalStateException("无法创建下载文件");
                OutputStream os = null;
                try {
                    os = getContentResolver().openOutputStream(uri);
                    if (os == null) throw new IllegalStateException("无法写入下载文件");
                    os.write(bytes);
                    os.flush();
                } finally {
                    if (os != null) {
                        try { os.close(); } catch (Exception ignored) {}
                    }
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                getContentResolver().update(uri, done, null, null);
                toastUi("已保存到「下载/云猫笔记」：" + safe);
                return Environment.DIRECTORY_DOWNLOADS + "/云猫笔记/" + safe;
            } else {
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = getFilesDir();
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("无法创建目录");
                File out = new File(dir, safe);
                FileOutputStream fos = new FileOutputStream(out);
                try {
                    fos.write(bytes);
                    fos.flush();
                } finally {
                    try { fos.close(); } catch (Exception ignored) {}
                }
                toastUi("已保存：" + out.getAbsolutePath());
                return out.getAbsolutePath();
            }
        }

        private String sanitizeFilename(String filename) {
            String name = filename == null ? "" : filename.trim();
            if (name.isEmpty()) name = "云猫笔记导出.txt";
            int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
            if (slash >= 0) name = name.substring(slash + 1);
            name = name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1F]", "_");
            if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "云猫笔记导出.txt";
            if (name.length() > 120) {
                int dot = name.lastIndexOf('.');
                String ext = dot > 0 && name.length() - dot <= 12 ? name.substring(dot) : "";
                name = name.substring(0, 120 - ext.length()) + ext;
            }
            return name;
        }
    }
}
