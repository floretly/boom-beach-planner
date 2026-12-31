package com.floretly.islandplanner;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import java.util.concurrent.atomic.AtomicReference;

/** Permission prompts and settings are opened only by an explicit in-app action. */
final class ReminderController {
    static final int REQUEST_NOTIFICATIONS = 103;
    private final Activity host;
    private final Runnable refresh;
    private final ReminderScheduler scheduler;
    private final AtomicReference<String> pending = new AtomicReference<>("");
    private String live;
    private boolean requesting;
    final Bridge bridge = new Bridge();

    ReminderController(Activity host, Runnable refresh) {
        this.host = host;
        this.refresh = refresh;
        this.scheduler = new ReminderScheduler(host);
    }

    void accept(Intent intent) {
        pending.set(scheduler.target(intent));
        refresh.run();
    }

    void resume() {
        if (live != null && scheduler.enabled()) scheduler.reconcile(live);
        refresh.run();
    }

    void permissionResult() {
        requesting = false;
        resume();
    }

    final class Bridge {
        @JavascriptInterface public String status() { return scheduler.status(); }
        @JavascriptInterface public String consume() { return pending.getAndSet(""); }
        @JavascriptInterface public void sync(String snapshot) {
            if (snapshot == null || snapshot.isEmpty() || snapshot.length() > 8192) return;
            host.runOnUiThread(() -> {
                if (host.isDestroyed() || host.isFinishing()) return;
                live = snapshot;
                scheduler.reconcile(snapshot);
                refresh.run();
            });
        }
        @JavascriptInterface public void action(String command) {
            if (command == null) return;
            host.runOnUiThread(() -> {
                if (host.isDestroyed() || host.isFinishing()) return;
                try {
                    switch (command) {
                        case "enable": enable(); break;
                        case "disable": scheduler.disable(); break;
                        case "quietOn":
                        case "quietOff":
                            scheduler.setQuiet("quietOn".equals(command));
                            if (scheduler.enabled()) scheduler.reconcile(live);
                            break;
                        case "test": scheduler.post(null); break;
                        case "settings": notificationSettings(); break;
                        case "exact":
                            if (Build.VERSION.SDK_INT >= 31 && !scheduler.exact()) {
                                settings(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                                        Uri.parse("package:" + host.getPackageName())));
                            }
                            break;
                        default: return;
                    }
                } catch (RuntimeException e) {
                    requesting = false;
                    scheduler.error("操作未完成，请在系统设置中检查海岛升级助手的通知权限。");
                }
                refresh.run();
            });
        }
    }

    private void enable() {
        if (requesting) return;
        scheduler.createChannel();
        scheduler.setEnabled(true);
        scheduler.reconcile(live);
        if (Build.VERSION.SDK_INT >= 33 && scheduler.needsPermission()) {
            if (!scheduler.asked() || host.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                scheduler.markAsked();
                requesting = true;
                host.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
            } else notificationSettings();
        } else if (!scheduler.allowed()) notificationSettings();
    }

    private void notificationSettings() {
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        if (scheduler.channelBlocked() && !scheduler.needsPermission()) {
            intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, ReminderScheduler.CHANNEL);
        }
        settings(intent.putExtra(Settings.EXTRA_APP_PACKAGE, host.getPackageName()));
    }

    private void settings(Intent intent) {
        try {
            host.startActivity(intent);
        } catch (RuntimeException unsupported) {
            host.startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + host.getPackageName())));
        }
    }
}
