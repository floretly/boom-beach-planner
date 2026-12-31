package com.floretly.islandplanner;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * All mutations run on the main thread, including broadcasts. Use a single alarm
 * for the nearest deadline. A late or superseded wakeup only rechecks current data.
 */
final class ReminderScheduler {
    static final String CHANNEL = "island_timers";
    static final String ACTION = "com.floretly.islandplanner.TIMERS";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final int TIMER = 100, TEST = 101;
    private final Context app;
    private final NotificationManager notices;
    private final AlarmManager alarms;
    private final SharedPreferences prefs;

    ReminderScheduler(Context context) {
        app = context.getApplicationContext();
        notices = app.getSystemService(NotificationManager.class);
        alarms = app.getSystemService(AlarmManager.class);
        prefs = app.getSharedPreferences("upgrade-reminders", Context.MODE_PRIVATE);
    }

    boolean enabled() { return prefs.getBoolean("enabled", false); }
    boolean asked() { return prefs.getBoolean("asked", false); }
    void markAsked() { prefs.edit().putBoolean("asked", true).apply(); }
    void setEnabled(boolean value) { prefs.edit().putBoolean("enabled", value).apply(); }
    void setQuiet(boolean value) { prefs.edit().putBoolean("quiet", value).apply(); }
    private boolean quiet() { return prefs.getBoolean("quiet", true); }
    boolean needsPermission() {
        return Build.VERSION.SDK_INT >= 33 && app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED;
    }
    boolean channelBlocked() {
        NotificationChannel channel = notices.getNotificationChannel(CHANNEL);
        return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }
    boolean allowed() {
        return !needsPermission() && notices.areNotificationsEnabled() && !channelBlocked();
    }
    boolean exact() {
        return Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms();
    }
    void createChannel() {
        NotificationChannel channel = new NotificationChannel(CHANNEL, "完工提醒",
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("建筑升级和研究所计时结束时提醒你确认进度、安排下一项。");
        notices.createNotificationChannel(channel);
    }

    String status() {
        try {
            JSONObject value = new JSONObject().put("enabled", enabled()).put("allowed", allowed())
                    .put("asked", asked()).put("exact", exact()).put("quiet", quiet());
            long at = prefs.getLong("at", 0);
            if (at > 0 && enabled() && allowed()) {
                value.put("nextAt", at).put("nextId", prefs.getLong("id", 0));
            }
            if (prefs.contains("error")) value.put("error", prefs.getString("error", ""));
            return value.toString();
        } catch (JSONException | RuntimeException unavailable) {
            return "{\"error\":\"无法读取系统提醒设置。\"}";
        }
    }

    // The launcher is exported. Never trust caller extras or execute commands from an intent.
    String target(Intent intent) {
        if (intent == null || intent.getAction() == null || !enabled()
                || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return "";
        try {
            for (ReminderPlan.Job job : saved().jobs) {
                if (job.sent && job.end <= System.currentTimeMillis()
                        && job.openAction().equals(intent.getAction())) return job.target().toString();
            }
        } catch (JSONException ignored) { /* Unknown or stale tap just opens the planner. */ }
        return "";
    }

    private ReminderPlan saved() throws JSONException {
        return ReminderPlan.restore(prefs.getString("plan", ""));
    }

    private PendingIntent wakeup() {
        Intent intent = new Intent(app, ReminderReceiver.class).setAction(ACTION);
        return PendingIntent.getBroadcast(app, 0, intent, FLAGS);
    }

    @SuppressLint("ScheduleExactAlarm") // Optional access checked below. Inexact delivery is supported.
    private void schedule(long at) {
        PendingIntent alarm = wakeup();
        if (at == Long.MAX_VALUE) {
            alarms.cancel(alarm);
            return;
        }
        if (exact()) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
                return;
            } catch (SecurityException revoked) {
                // The system may revoke special access between the check and the call.
            }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
    }

    private void clear() {
        alarms.cancel(wakeup());
        // This app posts only timer and test notifications.
        notices.cancelAll();
        prefs.edit().remove("plan").remove("id").remove("at").remove("error").apply();
    }

    void error(String message) {
        prefs.edit().putString("error", message).apply();
    }

    void reconcile(String live) {
        if (!enabled() && !prefs.contains("plan") && live != null) return;
        try {
            if (!enabled() || !allowed()) {
                clear();
                return;
            }
            createChannel();
            long now = System.currentTimeMillis();
            boolean quiet = quiet();
            ReminderPlan old = saved();
            ReminderPlan plan = live == null ? old : old.replace(live, now);
            for (ReminderPlan.Job job : old.jobs) {
                if (!job.sameTimer(plan.find(job.id))) notices.cancel(Long.toString(job.id), TIMER);
            }
            long first = Long.MAX_VALUE, id = 0;
            for (ReminderPlan.Job job : plan.jobs) {
                long at = plan.at(job, now, quiet);
                if (at <= now) {
                    post(job);
                    job.sent = true;
                } else if (at < first) {
                    first = at;
                    id = job.id;
                }
            }
            SharedPreferences.Editor editor = prefs.edit().putString("plan", plan.save()).remove("error");
            if (first != Long.MAX_VALUE) editor.putLong("at", first).putLong("id", id);
            else editor.remove("at").remove("id");
            editor.apply();
            schedule(first);
        } catch (JSONException | RuntimeException failure) {
            clear();
            error("无法安排提醒，请检查系统通知权限后再试。");
        }
    }

    void disable() {
        setEnabled(false);
        clear();
    }

    @SuppressLint("MissingPermission") // All callers check allowed() and handle revocation.
    void post(ReminderPlan.Job job) {
        if (!enabled() || !allowed()) return;
        Intent open = new Intent(app, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        String title, body;
        if (job == null) {
            title = "完工提醒已开启";
            body = "这是一条测试通知。建筑升级或研究到点后，你会在这里收到提醒。";
        } else {
            open.setAction(job.openAction());
            title = job.label + (job.lab ? " · 预计研究完成" : " · 预计升级完成");
            body = "已到预计时间，点此确认并" + (job.lab ? "研究下一项。" : "升级下一个。");
        }
        Notification notice = new Notification.Builder(app, CHANNEL)
                .setSmallIcon(R.drawable.ic_timer_notice).setColor(0xff2068ed)
                .setCategory(Notification.CATEGORY_REMINDER).setAutoCancel(true)
                .setContentTitle(title).setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(PendingIntent.getActivity(app, 0, open, FLAGS))
                .build();
        if (job == null) notices.notify(TEST, notice);
        else notices.notify(Long.toString(job.id), TIMER, notice);
    }
}
