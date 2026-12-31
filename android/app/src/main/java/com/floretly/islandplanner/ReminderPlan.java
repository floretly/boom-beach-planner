package com.floretly.islandplanner;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

/** Real timers only. The app does not start any projected successor in the background. */
final class ReminderPlan {
    private static final long MINUTE = 60_000L, DAY = 1440 * MINUTE;
    final int sleep, wake;
    final List<Job> jobs = new ArrayList<>();

    static final class Job {
        final long id, end;
        final String label;
        final int to;
        final boolean lab;
        boolean sent;

        Job(JSONObject json) throws JSONException {
            id = json.getLong("id");
            end = json.getLong("end");
            label = json.getString("label");
            to = json.getInt("to");
            lab = json.getBoolean("lab");
            if (id < 1 || id > 9007199254740991L || end < 0 || end > 8640000000000000L
                    || label.trim().isEmpty() || label.length() > 48 || to < 1 || to > 100) {
                throw new JSONException("Invalid timer");
            }
        }

        boolean sameTimer(Job other) {
            return other != null && id == other.id && end == other.end && to == other.to && lab == other.lab;
        }

        JSONObject target() throws JSONException {
            return new JSONObject().put("id", id).put("to", to).put("end", end);
        }

        String openAction() {
            return "com.floretly.islandplanner.TIMER." + id + "." + to + "." + end;
        }
    }

    private ReminderPlan(int sleep, int wake) {
        this.sleep = sleep;
        this.wake = wake;
    }

    static ReminderPlan restore(String saved) throws JSONException {
        if (saved.isEmpty()) return new ReminderPlan(1380, 540);
        JSONObject data = new JSONObject(saved);
        int sleep = data.getInt("sleep"), wake = data.getInt("wake");
        if (sleep < 0 || sleep >= 1440 || wake < 0 || wake >= 1440 || sleep == wake) {
            throw new JSONException("Invalid quiet hours");
        }
        ReminderPlan plan = new ReminderPlan(sleep, wake);
        JSONArray rows = data.getJSONArray("jobs");
        if (rows.length() > 5) throw new JSONException("Too many timers");
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            Job item = new Job(row);
            if (plan.find(item.id) != null) throw new JSONException("Duplicate timer");
            item.sent = row.optBoolean("sent");
            plan.jobs.add(item);
        }
        return plan;
    }

    String save() throws JSONException {
        JSONArray rows = new JSONArray();
        for (Job job : jobs) {
            rows.put(job.target().put("lab", job.lab).put("label", job.label).put("sent", job.sent));
        }
        return new JSONObject().put("sleep", sleep).put("wake", wake).put("jobs", rows).toString();
    }

    Job find(long id) {
        for (Job job : jobs) if (job.id == id) return job;
        return null;
    }

    ReminderPlan replace(String live, long now) throws JSONException {
        ReminderPlan next = restore(live);
        for (Job item : next.jobs) {
            Job old = find(item.id);
            // Do not replay already expired imports. A newly confirmed boost can
            // legitimately move a future deadline to this very instant.
            boolean justFinished = old != null && !old.sent && old.end > item.end
                    && old.to == item.to && old.lab == item.lab && item.end >= now - MINUTE;
            item.sent = item.sameTimer(old) ? old.sent : item.end <= now && !justFinished;
        }
        return next;
    }

    // Math matches web/sleep.ts (Beijing wall clock, bedtime inclusive).
    // Check the actual delivery time too, in case Android deferred an earlier alarm.
    long at(Job job, long now, boolean quiet) {
        if (job.sent) return Long.MAX_VALUE;
        long time = Math.max(now, job.end);
        if (!quiet) return time;
        long wall = Math.floorMod(time + 480 * MINUTE, DAY);
        long bed = sleep * MINUTE, rise = wake * MINUTE;
        boolean resting = bed > rise ? wall >= bed || wall < rise : wall >= bed && wall < rise;
        return resting ? time + (rise - wall + DAY) % DAY : time;
    }
}
