package com.yunmao.notes.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.common.HybridBinarizer;

import java.util.EnumSet;
import java.util.Hashtable;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 云猫笔记 · 原生扫码页
 * 使用旧版 Camera API + ZXing core 识别二维码，避免引入 AndroidX / CameraX 依赖。
 * 识别成功后通过 setResult 把文本交回 MainActivity，再回调页面 window.__mQrScanResult(text, error)。
 */
public class QrScanActivity extends Activity implements SurfaceHolder.Callback {
    private static final String TAG = "YunmaoQrScan";
    private static final int REQ_CAMERA = 2001;

    private SurfaceView mSurfaceView;
    private SurfaceHolder mHolder;
    private Camera mCamera;
    private boolean mSurfaceReady = false;
    private boolean mPermissionAsked = false;
    private int mPreviewW = 0;
    private int mPreviewH = 0;
    private boolean mFocusContinuous = false;

    private final AtomicBoolean mDecoding = new AtomicBoolean(false);
    private final AtomicBoolean mDone = new AtomicBoolean(false);
    private ExecutorService mDecoder;
    private final Handler mMainHandler = new Handler(Looper.getMainLooper());
    private Runnable mFocusRunnable;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            initScanner(savedInstanceState);
        } catch (Throwable t) {
            Log.e(TAG, "init scanner failed", t);
            finishWithError("camera");
        }
    }

    private void initScanner(Bundle savedInstanceState) {
        setFinishOnTouchOutside(false);
        Window w = getWindow();
        // 保持与 mobile.1 一致的简单系统栏设置，避免不同 ROM 在 edge-to-edge 下异常
        w.setStatusBarColor(Color.BLACK);
        w.setNavigationBarColor(Color.BLACK);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                int flags = w.getDecorView().getSystemUiVisibility();
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
                w.getDecorView().setSystemUiVisibility(flags);
            }
        } catch (Throwable ignored) { }

        mDecoder = Executors.newSingleThreadExecutor();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        mSurfaceView = new SurfaceView(this);
        mSurfaceView.getHolder().addCallback(this);
        root.addView(mSurfaceView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        root.addView(new ScanOverlayView(this), new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        TextView back = new TextView(this);
        back.setText("‹ 返回");
        back.setTextColor(Color.WHITE);
        back.setTextSize(16f);
        back.setPadding(dp(14), dp(8), dp(14), dp(8));
        GradientDrawable backBg = new GradientDrawable();
        backBg.setColor(0x66000000);
        backBg.setCornerRadius(dp(18));
        back.setBackground(backBg);
        back.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finishWithError("cancel");
            }
        });
        FrameLayout.LayoutParams backLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.START);
        backLp.leftMargin = dp(14);
        backLp.topMargin = dp(12);
        root.addView(back, backLp);

        TextView title = new TextView(this);
        title.setText("扫一扫");
        title.setTextColor(Color.WHITE);
        title.setTextSize(17f);
        title.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams titleLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        titleLp.topMargin = dp(18);
        root.addView(title, titleLp);

        TextView hint = new TextView(this);
        hint.setText("电脑端打开「设置 → 手机同步 → 生成同步二维码」\n手机与电脑连接同一个 Wi-Fi，对准二维码即可自动识别");
        hint.setTextColor(0xE6FFFFFF);
        hint.setTextSize(13f);
        hint.setGravity(Gravity.CENTER);
        hint.setLineSpacing(dp(3), 1f);
        hint.setPadding(dp(18), dp(10), dp(18), dp(10));
        GradientDrawable hintBg = new GradientDrawable();
        hintBg.setColor(0x99000000);
        hintBg.setCornerRadius(dp(12));
        hint.setBackground(hintBg);
        FrameLayout.LayoutParams hintLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        hintLp.bottomMargin = dp(34);
        hintLp.leftMargin = dp(20);
        hintLp.rightMargin = dp(20);
        root.addView(hint, hintLp);

        setContentView(root);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            mPermissionAsked = true;
            try {
                requestPermissions(new String[]{ Manifest.permission.CAMERA }, REQ_CAMERA);
            } catch (Throwable t) {
                Log.w(TAG, "request camera permission failed", t);
                finishWithError("permission");
            }
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }

    private boolean hasCameraPermission() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean backCameraId(int[] outFacing) {
        Camera.CameraInfo info = new Camera.CameraInfo();
        int count = Camera.getNumberOfCameras();
        for (int i = 0; i < count; i++) {
            Camera.getCameraInfo(i, info);
            if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) {
                if (outFacing != null) outFacing[0] = info.facing;
                return true;
            }
        }
        return false;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_CAMERA) {
            try {
                if (grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    tryOpenCamera();
                } else {
                    finishWithError("permission");
                }
            } catch (Throwable t) {
                Log.w(TAG, "handle camera permission result failed", t);
                finishWithError("permission");
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    protected void onResume() {
        super.onResume();
        try {
            if (hasCameraPermission()) tryOpenCamera();
        } catch (Throwable t) {
            Log.w(TAG, "onResume camera failed", t);
            finishWithError("camera");
        }
    }

    @Override
    protected void onPause() {
        releaseCamera();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        releaseCamera();
        if (mDecoder != null) {
            try { mDecoder.shutdownNow(); } catch (Exception ignored) {}
            mDecoder = null;
        }
        super.onDestroy();
    }

    private void tryOpenCamera() {
        if (mCamera != null || !mSurfaceReady || mHolder == null || !hasCameraPermission() || mDone.get()) return;
        Camera camera = null;
        try {
            int cameraId = 0;
            int facing = Camera.CameraInfo.CAMERA_FACING_BACK;
            boolean hasBack = backCameraId(new int[1]);
            int count = Camera.getNumberOfCameras();
            if (count <= 0) { finishWithError("camera"); return; }
            if (hasBack) {
                Camera.CameraInfo info = new Camera.CameraInfo();
                for (int i = 0; i < count; i++) {
                    Camera.getCameraInfo(i, info);
                    if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) { cameraId = i; facing = info.facing; break; }
                }
            } else {
                cameraId = 0;
            }
            camera = Camera.open(cameraId);
            if (camera == null) { finishWithError("camera"); return; }
            mCamera = camera;
            Camera.CameraInfo info = new Camera.CameraInfo();
            Camera.getCameraInfo(cameraId, info);
            Camera.Parameters params = camera.getParameters();
            List<Camera.Size> sizes = params.getSupportedPreviewSizes();
            if (sizes != null && !sizes.isEmpty()) {
                Camera.Size best = sizes.get(0);
                long bestScore = Long.MAX_VALUE;
                for (Camera.Size s : sizes) {
                    if (s.width > 1920) continue;
                    long score = Math.abs(s.width - 1280L) + Math.abs(s.height - 720L);
                    if (score < bestScore) { bestScore = score; best = s; }
                }
                mPreviewW = best.width;
                mPreviewH = best.height;
                params.setPreviewSize(mPreviewW, mPreviewH);
            }
            List<String> focusModes = params.getSupportedFocusModes();
            if (focusModes != null) {
                if (focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                    params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
                    mFocusContinuous = true;
                } else if (focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO)) {
                    params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
                    mFocusContinuous = true;
                } else if (focusModes.contains(Camera.Parameters.FOCUS_MODE_AUTO)) {
                    params.setFocusMode(Camera.Parameters.FOCUS_MODE_AUTO);
                    mFocusContinuous = false;
                }
            }
            try { params.setRecordingHint(true); } catch (Exception ignored) {}
            camera.setParameters(params);
            camera.setDisplayOrientation(facing == Camera.CameraInfo.CAMERA_FACING_FRONT ? 270 : 90);
            camera.setPreviewDisplay(mHolder);
            camera.setPreviewCallback(new Camera.PreviewCallback() {
                @Override
                public void onPreviewFrame(byte[] data, Camera cam) {
                    if (data == null || mDone.get() || mPreviewW <= 0 || mPreviewH <= 0) return;
                    if (!mDecoding.compareAndSet(false, true)) return;
                    final int w = mPreviewW, h = mPreviewH;
                    final byte[] frame = java.util.Arrays.copyOf(data, data.length);
                    ExecutorService ex = mDecoder;
                    if (ex == null) { mDecoding.set(false); return; }
                    try {
                        ex.execute(new Runnable() {
                            @Override
                            public void run() {
                                try { decodeFrame(frame, w, h); }
                                finally { mDecoding.set(false); }
                            }
                        });
                    } catch (Exception e) {
                        mDecoding.set(false);
                    }
                }
            });
            camera.startPreview();
            schedulePeriodicFocus();
        } catch (Throwable e) {
            Log.w(TAG, "openCamera failed", e);
            try { if (camera != null && mCamera != camera) camera.release(); } catch (Throwable ignored) {}
            releaseCamera();
            finishWithError("camera");
        }
    }

    private void schedulePeriodicFocus() {
        if (mFocusContinuous || mCamera == null) return;
        if (mFocusRunnable != null) mMainHandler.removeCallbacks(mFocusRunnable);
        mFocusRunnable = new Runnable() {
            @Override
            public void run() {
                if (mCamera == null) return;
                try { mCamera.autoFocus(null); } catch (Exception ignored) {}
                mMainHandler.postDelayed(this, 1200);
            }
        };
        mMainHandler.postDelayed(mFocusRunnable, 900);
    }

    private void decodeFrame(byte[] data, int w, int h) {
        if (mDone.get()) return;
        try {
            PlanarYUVLuminanceSource source = new PlanarYUVLuminanceSource(data, w, h, 0, 0, w, h, false);
            BinaryBitmap bitmap = new BinaryBitmap(new HybridBinarizer(source));
            Hashtable<DecodeHintType, Object> hints = new Hashtable<>();
            hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
            hints.put(DecodeHintType.POSSIBLE_FORMATS, EnumSet.of(BarcodeFormat.QR_CODE));
            hints.put(DecodeHintType.CHARACTER_SET, "UTF-8");
            MultiFormatReader reader = new MultiFormatReader();
            reader.setHints(hints);
            final String text = reader.decodeWithState(bitmap).getText();
            if (text != null && !text.isEmpty() && mDone.compareAndSet(false, true)) {
                mMainHandler.post(new Runnable() {
                    @Override
                    public void run() { finishWithText(text); }
                });
            }
        } catch (Exception ignored) {
            // 普通帧未识别出二维码，继续等待下一帧
        }
    }

    private void finishWithText(String text) {
        Intent out = new Intent();
        out.putExtra("text", text == null ? "" : text);
        setResult(RESULT_OK, out);
        finish();
    }

    private void finishWithError(String error) {
        if (mDone.compareAndSet(false, true) || !isFinishing()) {
            try {
                Intent out = new Intent();
                out.putExtra("error", error == null ? "camera" : error);
                setResult(RESULT_CANCELED, out);
            } catch (Exception ignored) {}
            finish();
        }
    }

    private void releaseCamera() {
        if (mFocusRunnable != null) {
            mMainHandler.removeCallbacks(mFocusRunnable);
            mFocusRunnable = null;
        }
        if (mCamera != null) {
            try { mCamera.setPreviewCallback(null); } catch (Exception ignored) {}
            try { mCamera.stopPreview(); } catch (Exception ignored) {}
            try { mCamera.release(); } catch (Exception ignored) {}
            mCamera = null;
        }
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
        mHolder = holder;
        mSurfaceReady = true;
        try { tryOpenCamera(); } catch (Throwable t) { Log.w(TAG, "surfaceCreated failed", t); finishWithError("camera"); }
    }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
        mHolder = holder;
        try {
            if (mCamera != null) {
                try { mCamera.setPreviewDisplay(holder); mCamera.startPreview(); } catch (Throwable ignored) {}
            } else {
                tryOpenCamera();
            }
        } catch (Throwable t) {
            Log.w(TAG, "surfaceChanged failed", t);
            finishWithError("camera");
        }
    }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        mSurfaceReady = false;
        releaseCamera();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        finishWithError("cancel");
    }

    /** 半透明遮罩 + 取景框 + 四角 + 扫描线 */
    private class ScanOverlayView extends View {
        private final Paint maskPaint = new Paint();
        private final Paint cornerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint linePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF frameRect = new RectF();

        ScanOverlayView(Activity ctx) {
            super(ctx);
            maskPaint.setColor(0x88000000);
            cornerPaint.setColor(0xFF7EA6FF);
            cornerPaint.setStyle(Paint.Style.STROKE);
            cornerPaint.setStrokeWidth(dp(3.5f));
            cornerPaint.setStrokeCap(Paint.Cap.ROUND);
            linePaint.setColor(0xCC8DB0FF);
            linePaint.setStrokeWidth(dp(2f));
            linePaint.setStrokeCap(Paint.Cap.ROUND);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth(), h = getHeight();
            int size = (int) Math.min(w * 0.68f, h * 0.46f);
            int left = (w - size) / 2;
            int top = (int) (h * 0.32f) - size / 2;
            if (top < dp(70)) top = dp(70);
            frameRect.set(left, top, left + size, top + size);

            canvas.drawRect(0, 0, w, frameRect.top, maskPaint);
            canvas.drawRect(0, frameRect.bottom, w, h, maskPaint);
            canvas.drawRect(0, frameRect.top, frameRect.left, frameRect.bottom, maskPaint);
            canvas.drawRect(frameRect.right, frameRect.top, w, frameRect.bottom, maskPaint);

            float len = dp(26f);
            float rad = dp(12f);
            RectF r = frameRect;
            // 四角圆角取景框
            canvas.drawLine(r.left + rad, r.top, r.left + len, r.top, cornerPaint);
            canvas.drawLine(r.left, r.top + rad, r.left, r.top + len, cornerPaint);
            canvas.drawArc(new RectF(r.left, r.top, r.left + rad * 2, r.top + rad * 2), 180, 90, false, cornerPaint);

            canvas.drawLine(r.right - len, r.top, r.right - rad, r.top, cornerPaint);
            canvas.drawLine(r.right, r.top + rad, r.right, r.top + len, cornerPaint);
            canvas.drawArc(new RectF(r.right - rad * 2, r.top, r.right, r.top + rad * 2), 270, 90, false, cornerPaint);

            canvas.drawLine(r.left + rad, r.bottom, r.left + len, r.bottom, cornerPaint);
            canvas.drawLine(r.left, r.bottom - rad, r.left, r.bottom - len, cornerPaint);
            canvas.drawArc(new RectF(r.left, r.bottom - rad * 2, r.left + rad * 2, r.bottom), 90, 90, false, cornerPaint);

            canvas.drawLine(r.right - len, r.bottom, r.right - rad, r.bottom, cornerPaint);
            canvas.drawLine(r.right, r.bottom - rad, r.right, r.bottom - len, cornerPaint);
            canvas.drawArc(new RectF(r.right - rad * 2, r.bottom - rad * 2, r.right, r.bottom), 0, 90, false, cornerPaint);

            if (!mDone.get()) {
                long period = 2600L;
                float t = (SystemClock.uptimeMillis() % period) / (float) period;
                float y = r.top + dp(10f) + (r.height() - dp(20f)) * t;
                canvas.drawLine(r.left + dp(12f), y, r.right - dp(12f), y, linePaint);
                postInvalidateOnAnimation();
            }
        }
    }
}
