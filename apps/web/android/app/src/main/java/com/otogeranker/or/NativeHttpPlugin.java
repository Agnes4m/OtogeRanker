package com.otogeranker.or;

import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;

/**
 * Native HTTP bridge that mirrors expo/fetch in rRanker: issues requests with
 * HttpURLConnection (the native networking stack) instead of the WebView's
 * fetch, bypassing WebView CORS/DNS issues on https://localhost.
 */
@CapacitorPlugin(name = "NativeHttp")
public class NativeHttpPlugin extends Plugin {
    private static final String TAG = "NativeHttp";
    private static final int DEFAULT_TIMEOUT_MS = 15000;
    private static final int MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MiB

    private final ExecutorService executor = Executors.newCachedThreadPool();

    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url");
        final String method = call.getString("method", "GET").toUpperCase(Locale.ROOT);
        final int timeoutMs = call.getInt("timeoutMs", DEFAULT_TIMEOUT_MS);
        final JSONObject headersObj = call.getObject("headers");
        final String body = call.getString("body", null);
        if (url == null || url.isEmpty()) {
            call.reject("url is required");
            return;
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setRequestMethod(method);
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Accept-Encoding", "gzip");
                if (headersObj != null) {
                    Iterator<String> keys = headersObj.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        conn.setRequestProperty(key, headersObj.getString(key));
                    }
                }
                if ("POST".equals(method) || "PUT".equals(method) || "PATCH".equals(method)) {
                    conn.setDoOutput(true);
                    byte[] outBytes = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
                    conn.setRequestProperty("Content-Length", String.valueOf(outBytes.length));
                    OutputStream os = conn.getOutputStream();
                    try {
                        os.write(outBytes);
                    } finally {
                        os.close();
                    }
                }

                int status = conn.getResponseCode();
                String encoding = conn.getHeaderField("Content-Encoding");
                boolean gzipped = encoding != null && encoding.toLowerCase(Locale.ROOT).contains("gzip");
                InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String responseBody = readStream(in, gzipped);

                JSObject result = new JSObject();
                result.put("status", status);
                result.put("ok", status >= 200 && status < 300);
                result.put("body", responseBody);
                JSONObject respHeaders = new JSONObject();
                for (int i = 0; ; i++) {
                    String name = conn.getHeaderFieldKey(i);
                    String value = conn.getHeaderField(i);
                    if (name == null && value == null) break;
                    if (name != null) respHeaders.put(name, value);
                }
                result.put("headers", respHeaders);
                call.resolve(result);
            } catch (SocketTimeoutException e) {
                call.reject("timeout", "request timed out after " + timeoutMs + "ms", e);
            } catch (Exception e) {
                Log.e(TAG, "request failed: " + e.getMessage(), e);
                call.reject("request_failed", e.getMessage() == null ? e.toString() : e.getMessage(), e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static String readStream(InputStream in, boolean gzipped) throws IOException {
        if (in == null) return "";
        InputStream source = gzipped ? new GZIPInputStream(in) : in;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(source, StandardCharsets.UTF_8))) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            char[] buf = new char[4096];
            int n;
            int total = 0;
            while ((n = reader.read(buf)) != -1) {
                total += n;
                if (total > MAX_BODY_BYTES) throw new IOException("response body too large");
                String s = new String(buf, 0, n);
                bos.write(s.getBytes(StandardCharsets.UTF_8));
            }
            return bos.toString("UTF-8");
        } finally {
            source.close();
        }
    }
}
