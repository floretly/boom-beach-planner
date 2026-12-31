package com.floretly.islandplanner;

import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

/** Run with a JSON.org jar on the JDK classpath. The live check is opt-in. */
public final class ReleaseClientTest {
    private static void verify(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    private static void rejects(String input) throws Exception {
        try {
            ReleaseClient.parse(input, "1.0.3");
            throw new AssertionError("Accepted an invalid release");
        } catch (IOException expected) { }
    }
    private static JSONObject fixture() {
        String file = "IslandPlanner-1.0.10.apk";
        JSONObject apk = new JSONObject()
                .put("name", file).put("state", "uploaded").put("size", 912345)
                .put("browser_download_url","https://github.com/floretly/boom-beach-planner/releases/download/v1.0.10/" + file)
                .put("digest", "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
        return new JSONObject().put("tag_name", "v1.0.10")
                .put("draft",false).put("prerelease",false).put("body","  测试更新\n")
                .put("assets",new JSONArray().put(apk).put(new JSONObject().put("name","SHA256SUMS.txt")));
    }
    public static void main(String[] args) throws Exception {
        String good=fixture().toString();
        verify(ReleaseClient.parse(good,"1.0.10")==null);
        verify(ReleaseClient.parse(good,"1.1.0")==null);
        ReleaseClient.Release release=ReleaseClient.parse(good,"1.0.3");
        verify(release.version.equals("1.0.10") && release.notes.equals("测试更新") &&
                release.asset.size==912345 && release.digest.length()==71);
        for(String flag:new String[]{"draft","prerelease"}) rejects(fixture().put(flag,true).toString());
        rejects(fixture().put("tag_name","v1.0.10-rc").toString());
        rejects(fixture().put("assets",new JSONArray()).toString());
        rejects("not a release");
        for(String field:new String[]{"digest","size","state","browser_download_url"}) {
            JSONObject broken=fixture();
            broken.getJSONArray("assets").getJSONObject(0).remove(field);
            rejects(broken.toString());
        }
        System.out.println("PASS stable, draft, prerelease, current, downgrade, malformed and incomplete release responses");
        if(args.length==1 && "--live".equals(args[0])) {
            String live = ReleaseClient.request();
            ReleaseClient.Release result = ReleaseClient.parse(live,"0.0.0");
            verify(result!=null && ReleaseClient.parse(live,result.version)==null);
            System.out.println("PASS live public GitHub API: " + result.version + ", " + result.asset.name);
        }
    }
}
