package com.floretly.islandplanner;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** State is owned by the main thread. WebView can read an immutable snapshot
 * and request fixed operations, never supply a download URL or installation path. */
final class UpdateController {
    static final long INTERVAL = 6 * 60 * 60 * 1000L;
    static final long RETRY = 15 * 60 * 1000L;
    private final Activity host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Runnable notifyPage;
    private final SharedPreferences prefs;
    private final String installed;
    private boolean foreground, closed, automatic;
    private long lastCheck, retryAt;
    private int progress;
    private String phase = "idle";
    private String message = "";
    private ReleaseClient.Release latest;
    private File verified;
    private volatile String state = "{}";
    private final Runnable scheduledCheck = this::schedule;
    final Bridge bridge = new Bridge();

    UpdateController(Activity activity, Runnable notifyPage) {
        host = activity;
        this.notifyPage = notifyPage;
        prefs = host.getSharedPreferences("release-check", Context.MODE_PRIVATE);
        automatic = prefs.getBoolean("auto", true);
        try {
            installed = host.getPackageManager().getPackageInfo(host.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
        if (installed.equals(prefs.getString("installed", ""))) {
            lastCheck = prefs.getLong("checked", 0);
            retryAt = prefs.getLong("retry", 0);
            String previous = prefs.getString("metadata", "");
            if (!previous.isEmpty()) {
                try {
                    latest = ReleaseClient.parse(previous, installed);
                    phase = latest == null ? "current" : "available";
                } catch (IOException | RuntimeException invalid) {
                    lastCheck = 0;
                }
            }
            if (retryAt > System.currentTimeMillis()) {
                phase = "error";
                latest = null;
                message = "上次未能检查更新，请稍后重试。";
            }
        }
        updateSnapshot(false);
    }

    final class Bridge {
        @JavascriptInterface public String snapshot() { return state; }
        @JavascriptInterface public void check() { post(UpdateController.this::check); }
        @JavascriptInterface public void auto(boolean enabled) {
            post(() -> {
                automatic = enabled;
                prefs.edit().putBoolean("auto", enabled).apply();
                publish();
            });
        }
        @JavascriptInterface public void download() { post(UpdateController.this::download); }
        @JavascriptInterface public void install() { post(UpdateController.this::install); }
        @JavascriptInterface public void permission() {
            post(() -> {
                if (verified == null || !"ready".equals(phase)) return;
                if (allowed()) { publish(); return; }
                open(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + host.getPackageName())), "无法打开安装权限设置，可改用浏览器下载。");
            });
        }
        @JavascriptInterface public void browser() {
            post(() -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(ReleaseClient.SITE))
                    .addCategory(Intent.CATEGORY_BROWSABLE), "未找到浏览器，请在 GitHub 查看正式版。"));
        }
        private void post(Runnable action) {
            main.post(() -> { if (!closed && foreground) action.run(); });
        }
    }

    private void open(Intent intent, String error) {
        try { host.startActivity(intent); }
        catch (RuntimeException failed) { message = error; publish(); }
    }

    private boolean allowed() {
        try { return host.getPackageManager().canRequestPackageInstalls(); }
        catch (RuntimeException ignored) { return false; }
    }

    private void updateSnapshot(boolean notify) {
        try {
            state = new JSONObject().put("current", installed).put("phase", phase)
                    .put("automatic", automatic).put("lastCheck", lastCheck)
                    .put("latest", latest == null ? "" : latest.version)
                    .put("notes", latest == null ? "" : latest.notes)
                    .put("bytes", latest == null ? 0 : latest.asset.size)
                    .put("progress", progress).put("message", message)
                    .put("canInstall", allowed()).toString();
        } catch (JSONException impossible) { return; }
        if (notify && foreground && !closed) notifyPage.run();
    }

    private void publish() {
        updateSnapshot(true);
        schedule();
    }

    private void schedule() {
        main.removeCallbacks(scheduledCheck);
        if (closed || !foreground || !automatic || "checking".equals(phase)
                || "ready".equals(phase) || "downloading".equals(phase)) return;
        long now = System.currentTimeMillis();
        long wait = retryAt > 0 ? retryAt - now : lastCheck + INTERVAL - now;
        if (wait <= 0 || wait > INTERVAL) check();
        else main.postDelayed(scheduledCheck, wait);
    }

    private void check() {
        if (closed || "checking".equals(phase) || "downloading".equals(phase)) return;
        phase = "checking";
        message = "";
        progress = 0;
        latest = null;
        verified = null;
        updateSnapshot(true);
        io.execute(() -> {
            try {
                String body = ReleaseClient.request();
                ReleaseClient.Release next = ReleaseClient.parse(body, installed);
                main.post(() -> {
                    if (closed) return;
                    lastCheck = System.currentTimeMillis();
                    retryAt = 0;
                    latest = next;
                    phase = next == null ? "current" : "available";
                    prefs.edit().putString("installed", installed).putLong("checked", lastCheck)
                            .putString("metadata", body.length() <= 32768 ? body : "")
                            .remove("retry").apply();
                    publish();
                });
            } catch (IOException | RuntimeException e) {
                main.post(() -> {
                    if (closed) return;
                    retryAt = System.currentTimeMillis() + RETRY;
                    prefs.edit().putString("installed", installed).putLong("retry", retryAt)
                            .remove("metadata").putLong("checked", lastCheck).apply();
                    message = e instanceof IOException ? e.getMessage() : "未能检查更新，请稍后再试。";
                    phase = "error";
                    publish();
                });
            }
        });
    }

    private void download() {
        if (closed || !"available".equals(phase) || latest == null) return;
        ReleaseClient.Release release = latest;
        Context app = host.getApplicationContext();
        phase = "downloading";
        message = "";
        progress = 0;
        publish();
        io.execute(() -> {
            try {
                File file = UpdatePackage.download(app, release.asset.url, release.version,
                        release.asset.size, release.digest, percent -> main.post(() -> {
                            if (closed || !"downloading".equals(phase) || progress == percent) return;
                            progress = percent;
                            updateSnapshot(true);
                        }));
                main.post(() -> {
                    if (closed) return;
                    verified = file;
                    progress = 100;
                    phase = "ready";
                    publish();
                });
            } catch (IOException | RuntimeException failure) {
                main.post(() -> {
                    if (closed) return;
                    phase = "available";
                    message = failure instanceof IOException ? failure.getMessage() : "下载失败，请重试。";
                    progress = 0;
                    publish();
                });
            }
        });
    }

    private void install() {
        if (closed || !"ready".equals(phase) || verified == null) return;
        try {
            UpdatePackage.install(host, verified);
            message = "";
        } catch (IOException e) {
            message = e.getMessage();
            if (!verified.isFile()) {
                verified = null;
                phase = "available";
                progress = 0;
            }
        }
        publish();
    }

    void resume() {
        foreground = true;
        publish();
    }

    void pause() {
        foreground = false;
        main.removeCallbacks(scheduledCheck);
    }

    void close() {
        closed = true;
        pause();
        io.shutdownNow();
    }
}
