package com.floretly.islandplanner;

import java.util.List;
import java.util.regex.Pattern;

/** Rules for stable releases and their GitHub-hosted APKs. */
public final class ReleasePolicy {
    public static final long MAX_APK_BYTES = 64L * 1024 * 1024;
    private static final String DOWNLOAD =
            "https://github.com/floretly/boom-beach-planner/releases/download/";
    private static final String NUMBER = "(?:0|[1-9][0-9]{0,9})";
    private static final Pattern TAG = Pattern.compile("v?" + NUMBER + "(?:\\." + NUMBER + "){2}");
    private static final Pattern APK = Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9._-]{0,250}\\.apk");
    private static final Pattern NAMED_VERSION =
            Pattern.compile("IslandPlanner-v?[0-9]+\\.[0-9]+\\.[0-9]+\\.apk");

    private ReleasePolicy() {}

    public static final class Asset {
        public final String name;
        public final String url;
        public final long size;

        public Asset(String name, String url, long size) {
            this.name = name;
            this.url = url;
            this.size = size;
        }
    }

    /** Return the numeric version without the optional v prefix, or null. */
    public static String version(String tag) {
        if (tag == null || !TAG.matcher(tag).matches()) return null;
        String value = tag.startsWith("v") ? tag.substring(1) : tag;
        try {
            for (String part : value.split("\\.")) Integer.parseInt(part);
        } catch (NumberFormatException overflow) {
            return null;
        }
        return value;
    }

    public static boolean isNewer(String tag, String installed) {
        String next = version(tag);
        String current = version(installed);
        if (next == null || current == null) return false;
        String[] a = next.split("\\.");
        String[] b = current.split("\\.");
        for (int i = 0; i < 3; i++) {
            int comparison = Integer.compare(Integer.parseInt(a[i]), Integer.parseInt(b[i]));
            if (comparison != 0) return comparison > 0;
        }
        return false;
    }

    /** Count APK names before validating the winner so a bad preferred asset
     * can never silently switch the user to a different build. */
    public static Asset choose(String tag, List<Asset> assets) {
        String release = version(tag);
        if (release == null || assets == null) return null;
        String preferred = "IslandPlanner-" + release + ".apk";
        Asset exact = null, single = null;
        int count = 0;
        for (Asset asset : assets) {
            if (asset == null || asset.name == null || !asset.name.endsWith(".apk")) continue;
            single = asset;
            count++;
            if (preferred.equals(asset.name)) {
                if (exact != null) return null;
                exact = asset;
            }
        }
        Asset winner = count == 1 ? single : exact;
        if (winner == null || winner.size <= 0 || winner.size > MAX_APK_BYTES) return null;
        String name = winner.name;
        if (!APK.matcher(name).matches() || name.contains("..")) return null;
        if (NAMED_VERSION.matcher(name).matches() && !preferred.equals(name)
                && !name.equals("IslandPlanner-v" + release + ".apk")) return null;
        // Both variable segments have strict ASCII grammars. Match the entire
        // address, including the release tag, instead of trusting a URL prefix.
        return (DOWNLOAD + tag + "/" + name).equals(winner.url) ? winner : null;
    }
}
