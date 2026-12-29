package app.nova.browser;

import java.io.*;
import java.net.*;
import javax.net.ssl.HttpsURLConnection;

/** Bounded, public HTTPS download. No browser cookies or auth headers,
 * no automatic redirects or custom trust manager. Native save chooser is
 * required by the Activity before calling this class. */
final class SafeDownload {
    private static final long MAX_BYTES = 256L * 1024 * 1024;
    private static final int MAX_REDIRECTS = 5;

    static URI https(String raw) throws IOException {
        try {
            URI u = new URI(raw);
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null ||
                u.getRawUserInfo() != null || u.getPort() > 65535) throw new IOException("HTTPS required");
            return u;
        } catch (IllegalArgumentException | URISyntaxException e) { throw new IOException("Invalid URL"); }
    }

    private static int port(URI u) { return u.getPort() < 0 ? 443 : u.getPort(); }

    static URI redirect(URI origin, URI previous, String location) throws IOException {
        if (location == null || location.length() > 8192) throw new IOException("Invalid redirect");
        final URI next;
        try { next = https(previous.resolve(location).toString()); }
        catch (IllegalArgumentException e) { throw new IOException("Invalid redirect"); }
        if (!origin.getHost().equalsIgnoreCase(next.getHost()) || port(origin) != port(next))
            throw new IOException("Cross-origin redirect denied");
        return next;
    }

    static void fetch(String raw, File destination) throws IOException {
        // WebView credentials are not copied. Refuse to use a separately
        // installed process-global cookie store instead of bypassing it.
        if (CookieHandler.getDefault() != null) throw new IOException("Unexpected cookie handler");
        URI origin = https(raw), current = origin;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (Thread.currentThread().isInterrupted()) throw new IOException("Cancelled");
            HttpsURLConnection cn = (HttpsURLConnection) current.toURL().openConnection();
            try {
                cn.setInstanceFollowRedirects(false);
                cn.setConnectTimeout(15000);
                cn.setReadTimeout(20000);
                cn.setUseCaches(false);
                cn.setRequestProperty("Accept-Encoding", "identity");
                int code = cn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    if (hop == MAX_REDIRECTS) throw new IOException("Too many redirects");
                    current = redirect(origin, current, cn.getHeaderField("Location"));
                    continue;
                }
                if (code != 200) throw new IOException("HTTP " + code);
                long length = cn.getContentLengthLong();
                if (length > MAX_BYTES) throw new IOException("File too large");
                try (InputStream input = cn.getInputStream(); OutputStream output = new BufferedOutputStream(new FileOutputStream(destination))) {
                    byte[] buffer = new byte[16384];
                    long total = 0;
                    for (int n; (n = input.read(buffer)) != -1;) {
                        if (Thread.currentThread().isInterrupted()) throw new IOException("Cancelled");
                        total += n;
                        if (total > MAX_BYTES) throw new IOException("File too large");
                        output.write(buffer, 0, n);
                    }
                    if (length >= 0 && total != length) throw new IOException("Incomplete file");
                }
                return;
            } finally { cn.disconnect(); }
        }
        throw new IOException("Too many redirects");
    }
}
