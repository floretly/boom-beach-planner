package com.floretly.islandplanner;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import javax.net.ssl.HttpsURLConnection;

/** Anonymous read of the public release. Neither game state nor credentials enter this class. */
final class ReleaseClient {
    static final String SITE = "https://github.com/floretly/boom-beach-planner/releases/latest";
    private static final String ENDPOINT =
            "https://api.github.com/repos/floretly/boom-beach-planner/releases/latest";
    private static final int LIMIT = 512 * 1024;

    static final class Release {
        final String version, notes, digest;
        final ReleasePolicy.Asset asset;
        Release(String version, String notes, ReleasePolicy.Asset asset, String digest) {
            this.version = version;
            this.notes = notes;
            this.asset = asset;
            this.digest = digest;
        }
    }

    static String request() throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(10000);
            connection.setRequestProperty("Accept", "application/vnd.github+json");
            connection.setRequestProperty("User-Agent", "IslandPlanner-Android");
            int response = connection.getResponseCode();
            if (response == 403 || response == 429) {
                throw new ResponseFailure("GitHub 暂时限制了请求，请稍后重试。");
            }
            if (response == 404) throw new ResponseFailure("暂时没有可查看的公开正式版本。");
            if (response != 200) throw new ResponseFailure("GitHub 暂时不可用，请稍后重试。");
            try (InputStream in = connection.getInputStream();
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = in.read(buffer)) != -1) {
                    if (out.size() + count > LIMIT) throw new ResponseFailure("版本信息过大，请在 GitHub 查看。");
                    out.write(buffer, 0, count);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (ResponseFailure failure) {
            throw failure;
        } catch (SocketTimeoutException timeout) {
            throw new IOException("连接 GitHub 超时，稍后可以重试。", timeout);
        } catch (IOException unavailable) {
            throw new IOException("无法连接 GitHub，请检查网络后重试。", unavailable);
        } finally {
            connection.disconnect();
        }
    }

    /** A null result is reserved for a valid release no newer than this installation. */
    static Release parse(String input, String installed) throws IOException {
        try {
            JSONObject data = new JSONObject(input);
            String tag = data.getString("tag_name");
            String version = ReleasePolicy.version(tag);
            if (version == null || ReleasePolicy.version(installed) == null
                    || data.getBoolean("draft") || data.getBoolean("prerelease")) {
                throw new IOException("未识别到可用的正式版本，请在 GitHub 查看。");
            }
            if (!ReleasePolicy.isNewer(tag, installed)) return null;
            List<ReleasePolicy.Asset> assets = new ArrayList<>();
            Map<ReleasePolicy.Asset,String> hashes = new IdentityHashMap<>();
            JSONArray files = data.getJSONArray("assets");
            for (int i = 0; i < files.length(); i++) {
                JSONObject file = files.getJSONObject(i);
                if (!"uploaded".equals(file.optString("state"))) continue;
                ReleasePolicy.Asset asset = new ReleasePolicy.Asset(file.optString("name"),
                        file.optString("browser_download_url"), file.optLong("size", -1));
                assets.add(asset);
                hashes.put(asset, file.optString("digest", ""));
            }
            ReleasePolicy.Asset asset = ReleasePolicy.choose(tag, assets);
            if (asset == null) throw new IOException("新版暂无可用的安卓安装包，请稍后重试。");
            String digest = hashes.get(asset);
            if (digest == null || !digest.matches("sha256:[0-9A-Fa-f]{64}")) {
                throw new IOException("新版缺少安装包校验信息，请在 GitHub 查看。");
            }
            String notes = data.isNull("body") ? "" : data.optString("body", "").trim();
            if (notes.length() > 1200) notes = notes.substring(0, 1200) + "…";
            return new Release(version, notes, asset, digest);
        } catch (JSONException invalid) {
            throw new IOException("无法解析版本信息，请稍后重试。", invalid);
        }
    }

    private static final class ResponseFailure extends IOException {
        ResponseFailure(String message) { super(message); }
    }
}
