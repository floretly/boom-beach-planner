package com.floretly.islandplanner;

import com.floretly.islandplanner.ReleasePolicy.Asset;
import java.util.Arrays;

/** Run with a JDK and no Android framework or testing libraries. */
public final class ReleasePolicyTest {
    private static final String TAG = "v1.0.10";
    private static final String BASE =
            "https://github.com/floretly/boom-beach-planner/releases/download/";
    private static final String NAME = "IslandPlanner-1.0.10.apk";
    private static int checks;

    private static void check(boolean success, String description) {
        checks++;
        if (!success) throw new AssertionError(description);
    }

    private static Asset asset(String name, long size) {
        return new Asset(name, BASE + TAG + "/" + name, size);
    }

    private static Asset select(Asset... assets) {
        return ReleasePolicy.choose(TAG, Arrays.asList(assets));
    }

    public static void main(String[] args) {
        check("1.0.10".equals(ReleasePolicy.version(TAG)), "normalize optional v");
        check("0.0.0".equals(ReleasePolicy.version("0.0.0")), "zero components");
        check(ReleasePolicy.isNewer(TAG, "1.0.9"), "10 is newer than 9");
        check(ReleasePolicy.isNewer("1.10.0", "v1.9.100"), "minor ordering");
        check(ReleasePolicy.isNewer("2.0.0", TAG), "major ordering");
        check(ReleasePolicy.isNewer("1.0.2147483647", "1.0.100"), "upper bound");
        check(!ReleasePolicy.isNewer("1.0.9", TAG), "downgrade");
        check(!ReleasePolicy.isNewer(TAG, "1.0.10"), "same version");
        check(!ReleasePolicy.isNewer("v1.0.11", "2.0.0"), "older major");

        Asset preferred = asset(NAME, 832478);
        for (String invalid : new String[]{null, "", "v1", "v1.2", "1.2.3.4", "1.0.10-beta",
                "v1.0.10-rc.1", "v2.3.4+dev", "01.2.3", "1.0.01", "-1.2.3", "1.2.2147483648",
                " 1.0.10", "v1.0.10\n", "v1.0.10/", "1.2.3/..", "1.2.３"}) {
            check(ReleasePolicy.version(invalid) == null, "malformed tag " + invalid);
            check(!ReleasePolicy.isNewer(invalid, "0.0.0"), "invalid candidate");
            check(!ReleasePolicy.isNewer(TAG, invalid), "invalid installed version");
            check(ReleasePolicy.choose(invalid, Arrays.asList(preferred)) == null, "unsafe tag");
        }

        Asset other = asset("app-release.apk", 1);
        Asset sum = asset("SHA256SUMS.txt", 91);
        check(select(sum, preferred) == preferred, "release with checksum");
        check(select(sum, other) == other, "single APK fallback");
        check(select(other, preferred, sum) == preferred, "prefer canonical APK");
        check(select(preferred, other) == preferred, "independent of ordering");
        check(select(other, asset("arm64.apk", 20)) == null, "ambiguous APKs");
        check(select(preferred, preferred) == null, "duplicate preferred APK");
        check(select(asset(NAME, 0), other) == null, "bad preferred APK");
        check(select(sum, null) == null && select() == null, "no APK");
        check(ReleasePolicy.choose(TAG, null) == null, "missing asset array");
        check(select(asset(NAME, 0)) == null && select(asset(NAME, -1)) == null, "empty APK");
        check(select(asset(NAME, 67108864L)) != null, "64 MiB is valid");
        check(select(asset(NAME, 67108865L)) == null, "over 64 MiB");
        check(select(new Asset(null, null, 1)) == null, "missing name");
        check(select(new Asset(NAME, null, 1)) == null, "missing URL");
        check(select(asset("IslandPlanner-1.0.9.apk", 1)) == null, "contradictory version");
        Asset bareTag = new Asset(NAME, BASE + "1.0.10/" + NAME, 1);
        check(ReleasePolicy.choose("1.0.10", Arrays.asList(bareTag)) == bareTag, "tag without v");
        for (String invalid : new String[]{"../file.apk", "a/../file.apk", "a\\file.apk",
                "a%2Ffile.apk", "file.apk?x.apk", "file #1.apk", "payload.apk.exe", ".apk",
                "app.apk\n", "a..b.apk", "app.zip"}) {
            check(select(asset(invalid, 1)) == null, "invalid name " + invalid);
        }
        String url = preferred.url;
        for (String invalid : new String[]{url + "?source=x", url + "#x", url + "/file.apk",
                url.replace("https:", "http:"), url.replace("github.com", "github.com.evil.test"),
                url.replace("github.com", "github.com@evil.test"), url.replace("github.com", "other.test"),
                url.replace("floretly", "someone"), url.replace("boom-beach-planner", "other"),
                url.replace(NAME, "other.apk"), url.replace(TAG, "v1.0.9"), bareTag.url}) {
            check(select(new Asset(NAME, invalid, 1)) == null, "invalid URL " + invalid);
        }
        System.out.println("PASS " + checks + " version and APK checks");
    }
}
