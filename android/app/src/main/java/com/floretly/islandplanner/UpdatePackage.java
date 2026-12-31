package com.floretly.islandplanner;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Looper;
import android.os.SystemClock;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.IntConsumer;

import javax.net.ssl.HttpsURLConnection;

/** User-initiated download and installation are separate actions. */
final class UpdatePackage {
    private static final long MAX_TIME_MS = 150_000;
    private static final AtomicBoolean BUSY = new AtomicBoolean();
    // Only a result from this process is eligible. Never adopt a leftover file on startup.
    private static volatile File verified;

    private UpdatePackage() {}

    private static final class Failure extends IOException {
        Failure(String message) { super(message); }
    }

    /** Run on a worker thread. Progress reaches 100 only after all checks pass. */
    static File download(Context app, String url, String expectedVersion, long expectedSize,
                         String digest, IntConsumer progress) throws IOException {
        if (Looper.getMainLooper() == Looper.myLooper()) throw new Failure("请在后台下载更新。");
        if (!BUSY.compareAndSet(false, true)) throw new Failure("正在下载更新，请稍候。");
        File pending = null;
        try {
            verified = null;
            String version = ReleasePolicy.version(expectedVersion);
            if (url == null || version == null || expectedSize < 1 || expectedSize > ReleasePolicy.MAX_APK_BYTES) {
                throw new Failure("安装包版本或大小不符合要求。");
            }
            URI origin = URI.create(url);
            String path = origin.getRawPath();
            String[] parts = path == null ? new String[0] : path.split("/", -1);
            if (parts.length < 3) throw new Failure("安装包地址不正确。");
            String name = parts[parts.length - 1];
            String tag = parts[parts.length - 2];
            ReleasePolicy.Asset asset = new ReleasePolicy.Asset(name, url, expectedSize);
            if (!version.equals(ReleasePolicy.version(tag))
                    || ReleasePolicy.choose(tag, Collections.singletonList(asset)) == null) {
                throw new Failure("安装包地址与发布版本不匹配。");
            }
            if (digest == null || !digest.matches("sha256:[0-9a-fA-F]{64}")) {
                throw new Failure("发布页缺少有效的 SHA-256 校验值，无法安全更新。");
            }
            byte[] expected = new byte[32];
            for (int i = 0; i < expected.length; i++) {
                expected[i] = (byte) Integer.parseInt(digest.substring(7 + i * 2, 9 + i * 2), 16);
            }
            File dir = new File(app.getCacheDir(), "updates");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new Failure("无法创建安装包缓存目录。");
            pending = File.createTempFile("pending-", ".apk", dir);
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            transfer(origin, pending, expectedSize, hash, progress);
            if (!MessageDigest.isEqual(expected, hash.digest())) {
                throw new Failure("安装包校验值不一致，已停止更新。");
            }
            verifyApplication(app, pending, version);
            File ready = new File(dir, "verified.apk");
            if (!pending.renameTo(ready)) throw new Failure("无法保存安装包，请检查可用空间。");
            verified = ready;
            if (progress != null) progress.accept(100);
            return ready;
        } catch (Failure e) {
            throw e;
        } catch (SocketTimeoutException e) {
            throw new Failure("下载超时，请稍后重试。");
        } catch (IOException | NoSuchAlgorithmException | PackageManager.NameNotFoundException
                 | RuntimeException e) {
            throw new Failure("无法下载或验证更新，请检查网络和可用空间。");
        } finally {
            if (pending != null && pending.exists()) pending.delete();
            BUSY.set(false);
        }
    }

    private static void checkTime(long start) throws Failure {
        if (Thread.currentThread().isInterrupted()) throw new Failure("下载已取消。");
        if (SystemClock.elapsedRealtime() - start >= MAX_TIME_MS) throw new Failure("下载超时，请重试。");
    }

    private static void transfer(URI source, File file, long size, MessageDigest hash,
                                 IntConsumer progress) throws IOException {
        long start = SystemClock.elapsedRealtime();
        URI target = source;
        for (int redirects = 0; redirects <= 4; redirects++) {
            checkTime(start);
            if (redirects > 0) {
                String host = target.getHost();
                if (!"https".equals(target.getScheme()) || target.getRawUserInfo() != null
                        || target.getPort() != -1 || target.getRawFragment() != null
                        || !("release-assets.githubusercontent.com".equals(host)
                        || "objects.githubusercontent.com".equals(host)
                        || "github-releases.githubusercontent.com".equals(host))) {
                    throw new Failure("下载跳转到了非预期站点，已停止更新。");
                }
            }
            HttpsURLConnection connection = (HttpsURLConnection) target.toURL().openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(10_000);
                connection.setReadTimeout(15_000);
                connection.setUseCaches(false);
                connection.setRequestProperty("User-Agent", "IslandPlanner-Android");
                connection.setRequestProperty("Accept-Encoding", "identity");
                int code = connection.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new Failure("下载链接失效，请重新检查更新。");
                    target = target.resolve(location);
                    continue;
                }
                if (code != 200) throw new Failure("下载失败（HTTP " + code + "），请稍后重试。");
                long length = connection.getContentLengthLong();
                if (length >= 0 && length != size) throw new Failure("安装包大小不一致，请重新检查更新。");
                try (InputStream in = connection.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                    byte[] buffer = new byte[32 * 1024];
                    long received = 0;
                    int last = -1;
                    int count;
                    while ((count = in.read(buffer)) != -1) {
                        checkTime(start);
                        received += count;
                        if (received > size) throw new Failure("安装包超出预期大小，已停止更新。");
                        out.write(buffer, 0, count);
                        hash.update(buffer, 0, count);
                        int percent = (int) Math.min(99, received * 100 / size);
                        if (progress != null && last != percent) {
                            progress.accept(percent);
                            last = percent;
                        }
                    }
                    if (received != size) throw new Failure("安装包下载不完整，请重试。");
                }
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new Failure("下载跳转次数过多，请稍后重试。");
    }

    @SuppressWarnings("deprecation")
    private static Signature[] signatures(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= 28) {
            return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
        }
        return info.signatures;
    }

    @SuppressWarnings("deprecation")
    private static void verifyApplication(Context app, File file, String version)
            throws IOException, PackageManager.NameNotFoundException {
        PackageManager pm = app.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28
                ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo installed = pm.getPackageInfo(app.getPackageName(), flags);
        PackageInfo candidate = pm.getPackageArchiveInfo(file.getAbsolutePath(), flags);
        if (candidate == null || !app.getPackageName().equals(candidate.packageName)) {
            throw new Failure("安装包无效或应用包名不匹配。");
        }
        if (candidate.applicationInfo == null || candidate.applicationInfo.minSdkVersion > Build.VERSION.SDK_INT) {
            throw new Failure("该版本不兼容当前 Android 系统。");
        }
        boolean newerCode = Build.VERSION.SDK_INT >= 28
                ? candidate.getLongVersionCode() > installed.getLongVersionCode()
                : candidate.versionCode > installed.versionCode;
        if (!newerCode || !version.equals(ReleasePolicy.version(candidate.versionName))
                || !ReleasePolicy.isNewer(version, installed.versionName)) {
            throw new Failure("安装包与目标版本不符，或当前已是更新版本。");
        }
        Signature[] current = signatures(installed);
        Signature[] incoming = signatures(candidate);
        if (current == null || incoming == null || current.length == 0 || current.length != incoming.length
                || !new HashSet<>(Arrays.asList(current)).equals(new HashSet<>(Arrays.asList(incoming)))) {
            throw new Failure("安装包签名与当前应用不符，已停止更新。");
        }
    }

    /** Requires a separate user tap on the main thread. Android handles final confirmation. */
    static void install(Activity context, File file) throws IOException {
        if (Looper.getMainLooper() != Looper.myLooper() || context.isFinishing() || context.isDestroyed()) {
            throw new Failure("请返回应用后再安装。");
        }
        // Use object identity to avoid installing an earlier or superseded download.
        if (file == null || file != verified || BUSY.get() || !file.isFile()) {
            throw new Failure("安装包已失效，请重新下载。");
        }
        try {
            if (!context.getPackageManager().canRequestPackageInstalls()) {
                throw new Failure("请先允许此应用安装更新。");
            }
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".updates", file);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(intent);
        } catch (RuntimeException e) {
            throw new Failure("无法打开系统安装器，请检查设备安装限制。");
        }
    }
}
