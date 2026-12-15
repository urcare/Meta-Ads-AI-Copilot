package com.metaads.copilot;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.lang.ref.WeakReference;

public class MainActivity extends Activity {
    private static final String APP_URL = "https://meta-ads-ai-copilot-ten.vercel.app";
    private static final String APP_HOST = "meta-ads-ai-copilot-ten.vercel.app";
    private static final int CAPTURE_REQUEST = 1001;
    private static final int FILE_PICKER_REQUEST = 1002;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 1003;
    private static final String GUIDANCE_CHANNEL_ID = "guidance";
    private static WeakReference<MainActivity> currentActivity = new WeakReference<>(null);
    /** True while the Copilot app itself is on screen: its own frames are not worth analysing. */
    private static volatile boolean inForeground;
    private static int guidanceNotificationId = 100;

    private WebView webView;
    private ValueCallback<Uri[]> filePickerCallback;

    static boolean isInForeground() {
        return inForeground;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        currentActivity = new WeakReference<>(this);
        createGuidanceChannel();

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFFFFFFF);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " CopilotAndroid/1.1");
        CookieManager.getInstance().setAcceptCookie(true);
        // Keep the page working at full priority while the employee is in another app.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        webView.addJavascriptInterface(new ScreenCaptureBridge(), "AndroidScreenCapture");
        webView.addJavascriptInterface(new AppBridge(), "CopilotAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost())) return false;
                // Other links (help pages, Meta Ads Manager…) open in their own app or the browser.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePickerCallback != null) filePickerCallback.onReceiveValue(null);
                filePickerCallback = callback;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                picker.setType(onlyImages(params.getAcceptTypes()) ? "image/*" : "*/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(picker, FILE_PICKER_REQUEST);
                    return true;
                } catch (RuntimeException error) {
                    filePickerCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
            }
        });

        FrameLayout root = new FrameLayout(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);
        if (savedInstanceState != null) webView.restoreState(savedInstanceState);
        else webView.loadUrl(APP_URL);
    }

    private static boolean onlyImages(String[] acceptTypes) {
        if (acceptTypes == null || acceptTypes.length == 0) return false;
        for (String type : acceptTypes) {
            for (String part : type.split(",")) {
                String t = part.trim();
                if (!t.isEmpty() && !t.startsWith("image/")) return false;
            }
        }
        return true;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        inForeground = true;
        // Guidance is visible in the app now, so clear its notifications.
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            for (int id = 100; id <= guidanceNotificationId; id++) manager.cancel(id);
        }
    }

    @Override
    protected void onPause() {
        inForeground = false;
        CookieManager.getInstance().flush();
        super.onPause();
    }

    private void requestScreenCapture() {
        // Guidance reaches the employee as notifications while they work in another app.
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
            return; // continues in onRequestPermissionsResult, whatever the answer
        }
        openCapturePrompt();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == NOTIFICATION_PERMISSION_REQUEST) openCapturePrompt();
    }

    private void openCapturePrompt() {
        MediaProjectionManager manager = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            dispatchCaptureError("Android screen capture is unavailable on this device.");
            return;
        }
        try {
            startActivityForResult(manager.createScreenCaptureIntent(), CAPTURE_REQUEST);
        } catch (RuntimeException error) {
            dispatchCaptureError("Android could not open the screen-sharing permission prompt.");
        }
    }

    private void stopCaptureService() {
        stopService(new Intent(this, ScreenCaptureService.class));
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == CAPTURE_REQUEST) {
            if (resultCode != RESULT_OK || data == null) {
                dispatchCaptureError("");
                return;
            }
            Intent service = new Intent(this, ScreenCaptureService.class);
            service.putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, resultCode);
            service.putExtra(ScreenCaptureService.EXTRA_RESULT_DATA, data);
            try {
                startForegroundService(service);
            } catch (RuntimeException error) {
                dispatchCaptureError("Android could not start screen sharing. Please try again.");
            }
            return;
        }

        if (requestCode == FILE_PICKER_REQUEST && filePickerCallback != null) {
            Uri[] selected = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    selected = new Uri[count];
                    for (int i = 0; i < count; i++) selected[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    selected = new Uri[]{data.getData()};
                }
            }
            filePickerCallback.onReceiveValue(selected);
            filePickerCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            // Keep the app (and any screen sharing) running instead of closing it.
            moveTaskToBack(true);
        }
    }

    @Override
    protected void onDestroy() {
        if (isFinishing()) stopCaptureService();
        if (filePickerCallback != null) {
            filePickerCallback.onReceiveValue(null);
            filePickerCallback = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidScreenCapture");
            webView.removeJavascriptInterface("CopilotAndroid");
            webView.destroy();
            webView = null;
        }
        if (currentActivity.get() == this) currentActivity.clear();
        super.onDestroy();
    }

    private void createGuidanceChannel() {
        NotificationChannel channel = new NotificationChannel(
                GUIDANCE_CHANNEL_ID,
                "AI guidance",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("New recommendations from your AI expert while you work in other apps.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }

    private void showGuidance(String title, String body) {
        if (inForeground) return; // the employee is already looking at the guidance
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }
        Intent open = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent tap = PendingIntent.getActivity(this, 2, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, GUIDANCE_CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setCategory(Notification.CATEGORY_RECOMMENDATION)
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build();
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(++guidanceNotificationId, notification);
    }

    private void shareText(String filename, String text) {
        Intent send = new Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, filename)
                .putExtra(Intent.EXTRA_TITLE, filename)
                .putExtra(Intent.EXTRA_TEXT, text);
        try {
            startActivity(Intent.createChooser(send, filename));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    static void dispatchStarted() {
        dispatchJavascript("window.__nativeScreenCaptureStarted && window.__nativeScreenCaptureStarted()");
    }

    static void dispatchFrame(String dataUrl) {
        String argument = org.json.JSONObject.quote(dataUrl);
        dispatchJavascript("window.__nativeScreenCaptureFrame && window.__nativeScreenCaptureFrame(" + argument + ")");
    }

    static void dispatchStopped() {
        dispatchJavascript("window.__nativeScreenCaptureStopped && window.__nativeScreenCaptureStopped()");
    }

    static void dispatchCaptureError(String message) {
        String argument = org.json.JSONObject.quote(message);
        dispatchJavascript("window.__nativeScreenCaptureError && window.__nativeScreenCaptureError(" + argument + ")");
    }

    static void dispatchAnalyzeNow() {
        dispatchJavascript("window.__nativeScreenCaptureAnalyzeNow && window.__nativeScreenCaptureAnalyzeNow()");
    }

    private static void dispatchJavascript(String script) {
        MainActivity activity = currentActivity.get();
        if (activity == null || activity.webView == null) return;
        activity.runOnUiThread(() -> {
            if (activity.webView != null) activity.webView.evaluateJavascript(script, null);
        });
    }

    public class ScreenCaptureBridge {
        @JavascriptInterface
        public void startCapture() {
            runOnUiThread(MainActivity.this::requestScreenCapture);
        }

        @JavascriptInterface
        public void stopCapture() {
            runOnUiThread(MainActivity.this::stopCaptureService);
        }
    }

    public class AppBridge {
        @JavascriptInterface
        public void notify(String title, String body) {
            if (title == null || body == null) return;
            String t = title.length() > 120 ? title.substring(0, 120) : title;
            String b = body.length() > 1500 ? body.substring(0, 1500) : body;
            runOnUiThread(() -> showGuidance(t, b));
        }

        @JavascriptInterface
        public void shareText(String filename, String text) {
            if (filename == null || text == null) return;
            runOnUiThread(() -> MainActivity.this.shareText(filename, text));
        }
    }

    public static class StopCaptureReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            context.stopService(new Intent(context, ScreenCaptureService.class));
        }
    }

    public static class AnalyzeNowReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            dispatchAnalyzeNow();
        }
    }
}
