package com.floretly.islandplanner;

import org.json.JSONException;
import java.time.OffsetDateTime;

/** Host-side tests use the same org.json jar as ReleaseClientTest. */
public final class ReminderPlanTest {
    private static long at(String when) {
        return OffsetDateTime.parse("2027-01-" + when + ":00+08:00").toInstant().toEpochMilli();
    }

    private static void check(boolean okay, String message) {
        if (!okay) throw new AssertionError(message);
    }

    private static String plan(long end) {
        return "{\"sleep\":1380,\"wake\":540,\"jobs\":["
                + "{\"id\":758,\"to\":16,\"label\":\"加农炮 #4\",\"lab\":false,\"end\":" + end + "},"
                + "{\"id\":400,\"to\":2,\"label\":\"极冻先锋\",\"lab\":true,\"end\":" + at("02T07:55") + "}]}";
    }

    public static void main(String[] args) throws Exception {
        long evening = at("01T20:00"), night = at("02T04:00"), morning = at("02T09:00");
        ReminderPlan empty = ReminderPlan.restore("");
        ReminderPlan p = empty.replace(plan(night), evening);
        check(p.at(p.find(758), evening, true) == morning, "4am deferred");
        check(p.at(p.find(400), evening, true) == morning, "lab on same wakeup");
        check(p.at(p.find(758), evening, false) == night, "quiet off");
        check(p.at(p.find(758), morning, true) == morning, "waking is inclusive");
        long bed = at("01T23:00");
        ReminderPlan edge = p.replace(plan(bed), evening);
        check(edge.at(edge.find(758), evening, true) == morning, "bedtime included");
        ReminderPlan early = p.replace(plan(bed - 1), evening);
        check(early.at(early.find(758), evening, true) == bed - 1, "one ms before bed");
        check(early.at(early.find(758), bed + 1, true) == morning, "late system delivery");
        ReminderPlan daytime = p.replace(plan(at("02T12:00")).replace("1380","660").replace("540,","780,"), evening);
        check(daytime.at(daytime.find(758), evening, true) == at("02T13:00"), "daytime quiet");
        ReminderPlan boosted = p.replace(plan(at("01T22:55")), evening);
        check(boosted.at(boosted.find(758), evening, true) == at("01T22:55"), "boost before bed");
        check(!boosted.find(758).sameTimer(p.find(758)), "old notification is stale");
        check(!p.replace(plan(evening), evening + 500).find(758).sent, "boost completes now");
        check(empty.replace(plan(evening), evening + 500).find(758).sent, "old imports not replayed");
        ReminderPlan undone = boosted.replace(plan(night), evening);
        check(undone.at(undone.find(758), evening, true) == morning, "undo restores reminder");
        p.find(758).sent = true;
        ReminderPlan restored = ReminderPlan.restore(p.save()).replace(plan(night), morning);
        check(restored.at(restored.find(758), morning, true) == Long.MAX_VALUE, "no replay after reboot");
        check(restored.at(restored.find(400), morning, true) == morning, "pending lab still due");
        check(!restored.replace(plan(morning + 60000), morning).find(758).sent, "new timer armed");
        check(p.replace("{\"sleep\":1380,\"wake\":540,\"jobs\":[]}", evening).jobs.isEmpty(), "cancel");
        for (String bad : new String[] {plan(night).replace("400,", "758,"), plan(night).replace("1380,", "540,")}) {
            try { ReminderPlan.restore(bad); throw new AssertionError("bad snapshot accepted"); }
            catch (JSONException expected) { /* required */ }
        }
        System.out.println("PASS quiet hours, delayed delivery, boosts, undo, restore, lab and validation");
    }
}
