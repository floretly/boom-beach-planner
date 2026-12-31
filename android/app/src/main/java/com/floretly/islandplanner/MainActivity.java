package com.floretly.islandplanner;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.provider.DocumentsContract;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** The page and its storage keep one origin across restarts and app updates. */
public final class MainActivity extends Activity {
    private static final String PAGE = "https://appassets.androidplatform.net/index.html";
    private static final int OPEN_BACKUP = 101;
    private static final int SAVE_BACKUP = 102;
    private static final int MAX_BACKUP = 1024 * 1024;
    private WebView web;
    private UpdateController updates;
    private ReminderController reminders;
    private ValueCallback<Uri[]> pendingOpen;
    private byte[] pendingSave;
    private Runnable unregisterBack;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        // PhoneWindow needs a DecorView before it can return the insets controller.
        fitSystemBars(root);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        web.setWebViewClient(new OfflineClient(getAssets()));
        web.setWebChromeClient(new FilePicker());
        web.addJavascriptInterface(new BackupExport(), "IslandBackup");
        updates = new UpdateController(this, () -> {
            if (isPlannerOpen()) {
                web.evaluateJavascript("window.dispatchEvent(new Event('island-update'))", null);
            }
        });
        web.addJavascriptInterface(updates.bridge, "IslandUpdates");
        reminders = new ReminderController(this, () -> {
            if (isPlannerOpen()) {
                web.evaluateJavascript("window.dispatchEvent(new Event('island-reminders'))", null);
            }
        });
        web.addJavascriptInterface(reminders.bridge, "IslandReminders");
        if (state == null) reminders.accept(getIntent());
        if (Build.VERSION.SDK_INT >= 33) {
            unregisterBack = BackGesture.register(this);
        }
        web.loadUrl(PAGE);
    }

    @SuppressWarnings("deprecation")
    private void fitSystemBars(FrameLayout root) {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController controller = window.getDecorView().getWindowInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(light, light);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
            root.post(root::requestApplyInsets);
        } else {
            // The decor view handles system insets and adjustResize on older releases.
            window.setStatusBarColor(Color.WHITE);
            window.setNavigationBarColor(Color.WHITE);
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private static final class OfflineClient extends WebViewClient {
        private final AssetManager assets;

        OfflineClient(AssetManager assets) {
            this.assets = assets;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.isForMainFrame() || !PAGE.equals(request.getUrl().toString());
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (request.isForMainFrame() && "GET".equals(request.getMethod())
                    && PAGE.equals(request.getUrl().toString())) {
                try {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    // JavascriptInterface is exposed to all frames. Allow only the bundled page.
                    headers.put("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; "
                            + "style-src 'unsafe-inline'; img-src data:; base-uri 'none'; "
                            + "form-action 'none'; frame-src 'none'; frame-ancestors 'none'");
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK",
                            headers, assets.open("index.html"));
                } catch (IOException e) {
                    return error(500, "Asset missing", "应用文件缺失，请重新安装海岛升级助手。");
                }
            }
            return error(403, "Forbidden", "");
        }

        private static WebResourceResponse error(int code, String reason, String text) {
            return new WebResourceResponse("text/plain", "UTF-8", code, reason, null,
                    new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
        }
    }

    private boolean isPlannerOpen() {
        return web != null && !isFinishing() && !isDestroyed() && PAGE.equals(web.getUrl());
    }

    private void toast(String message) {
        Toast.makeText(getApplicationContext(), message, Toast.LENGTH_SHORT).show();
    }

    private final class FilePicker extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                         FileChooserParams params) {
            if (!isPlannerOpen() || params.getMode() != FileChooserParams.MODE_OPEN
                    || pendingOpen != null || pendingSave != null) {
                result.onReceiveValue(null);
                return true;
            }
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/json", "text/json", "text/plain", "application/octet-stream"});
            pendingOpen = result;
            try {
                startActivityForResult(picker, OPEN_BACKUP);
            } catch (RuntimeException e) {
                pendingOpen = null;
                result.onReceiveValue(null);
                toast("无法打开系统文件选择器。");
            }
            return true;
        }
    }

    /** The user chooses the backup destination in DocumentsUI. */
    private final class BackupExport {
        @JavascriptInterface
        public void exportJson(String suggestedName, String json) {
            try {
                if (json == null || json.length() > MAX_BACKUP) throw new JSONException("Size");
                JSONObject envelope = new JSONObject(json);
                byte[] data = json.getBytes(StandardCharsets.UTF_8);
                if (!"island-xp".equals(envelope.optString("format"))
                        || envelope.optInt("version") != 1 || envelope.optJSONObject("state") == null
                        || data.length > MAX_BACKUP) {
                    throw new JSONException("Format");
                }
                runOnUiThread(() -> createBackup(suggestedName, data));
            } catch (JSONException e) {
                runOnUiThread(() -> toast("备份格式有误或文件超过 1 MB。"));
            }
        }
    }

    private void createBackup(String name, byte[] data) {
        if (!isPlannerOpen() || pendingSave != null || pendingOpen != null) return;
        if (name == null || !name.matches("海岛升级备份-[0-9]{10,16}[.]json")) {
            name = "海岛升级备份-" + System.currentTimeMillis() + ".json";
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json")
                .putExtra(Intent.EXTRA_TITLE, name);
        pendingSave = data;
        try {
            startActivityForResult(picker, SAVE_BACKUP);
        } catch (RuntimeException e) {
            pendingSave = null;
            toast("无法打开系统保存窗口。");
        }
    }

    private boolean hasDocumentGrant(Uri uri, int mode) {
        try {
            return uri != null && "content".equals(uri.getScheme())
                    && DocumentsContract.isDocumentUri(this, uri)
                    && checkUriPermission(uri, Process.myPid(), Process.myUid(), mode)
                            == PackageManager.PERMISSION_GRANTED;
        } catch (RuntimeException e) {
            return false;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        if (request == OPEN_BACKUP) {
            ValueCallback<Uri[]> callback = pendingOpen;
            pendingOpen = null;
            // The web form validates size, JSON schema and levels, then asks before restoring.
            boolean valid = callback != null && isPlannerOpen()
                    && hasDocumentGrant(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (callback != null) callback.onReceiveValue(valid ? new Uri[]{uri} : null);
            if (!valid && result == RESULT_OK) toast("无法读取文件，请重新选择备份。");
        } else if (request == SAVE_BACKUP) {
            byte[] data = pendingSave;
            pendingSave = null;
            if (result != RESULT_OK) return;
            if (data == null || !hasDocumentGrant(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION)) {
                toast("保存位置不可用，请重新导出。");
                return;
            }
            new Thread(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    if (out == null) throw new IOException("Missing output stream");
                    out.write(data);
                } catch (IOException | RuntimeException e) {
                    runOnUiThread(() -> toast("保存失败，请检查可用空间或更换位置。"));
                    return;
                }
                runOnUiThread(() -> toast("已保存备份。"));
            }, "island-backup").start();
        }
    }
    @android.annotation.TargetApi(33) // Guarded by SDK_INT in onCreate.
    private static final class BackGesture {
        static Runnable register(MainActivity activity) {
            OnBackInvokedDispatcher dispatcher = activity.getOnBackInvokedDispatcher();
            OnBackInvokedCallback callback = activity::handleBack;
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return () -> dispatcher.unregisterOnBackInvokedCallback(callback);
        }
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (!isPlannerOpen()) {
            finish();
            return;
        }
        // Let React tear down the dialog and reset its scroll lock before leaving the screen.
        web.evaluateJavascript("(() => {"
                + "const close = document.querySelector('dialog[open] .modalTop button');"
                + "if (close) { close.click(); return true; }"
                + "const home = document.querySelector('nav button');"
                + "if (home && !home.hasAttribute('aria-current')) { home.click(); return true; }"
                + "return false;})()", handled -> {
            if (isPlannerOpen() && !"true".equals(handled) && !moveTaskToBack(true)) finish();
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        reminders.accept(intent);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == ReminderController.REQUEST_NOTIFICATIONS) reminders.permissionResult();
    }

    @Override
    protected void onPause() {
        if (updates != null) updates.pause();
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        if (updates != null) updates.resume();
        if (reminders != null) reminders.resume();
        if (isPlannerOpen()) web.evaluateJavascript("window.dispatchEvent(new Event('focus'))", null);
    }

    @Override
    protected void onDestroy() {
        if (updates != null) updates.close();
        if (unregisterBack != null) unregisterBack.run();
        if (pendingOpen != null) pendingOpen.onReceiveValue(null);
        pendingOpen = null;
        pendingSave = null;
        if (web != null) {
            web.removeJavascriptInterface("IslandBackup");
            web.removeJavascriptInterface("IslandUpdates");
            web.removeJavascriptInterface("IslandReminders");
            web.stopLoading();
            if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
