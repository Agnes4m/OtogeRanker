package com.otogeranker.or;

import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Exposes the bundled maimai save parser to the WebView.
 * Mirrors rRanker's expo module: in {"op":"save","code":qr}, out save JSON.
 * nativeRead (JNI, bridge.c) dlopens libmaimai_tech.so; NULL → parser unavailable.
 */
@CapacitorPlugin(name = "MaimaiSave")
public class MaimaiSavePlugin extends Plugin {
    private static final String TAG = "MaimaiSave";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private native byte[] nativeRead(byte[] request);

    static {
        try {
            System.loadLibrary("maimai_save_bridge");
        } catch (UnsatisfiedLinkError e) {
            Log.e(TAG, "maimai_save_bridge missing: " + e.getMessage());
        }
    }

    @PluginMethod
    public void readSave(PluginCall call) {
        final String code = call.getString("code");
        if (code == null || code.isEmpty()) {
            call.reject("code is required");
            return;
        }
        executor.execute(() -> {
            String response;
            try {
                byte[] result = nativeRead(
                        ("{\"op\":\"save\",\"code\":" + jsonQuote(code) + "}").getBytes(java.nio.charset.StandardCharsets.UTF_8));
                response = result != null
                        ? new String(result, java.nio.charset.StandardCharsets.UTF_8)
                        : "{\"error\":{\"code\":\"NATIVE_UNAVAILABLE\"}}";
            } catch (Throwable t) {
                Log.e(TAG, "readSave failed: " + t.getMessage(), t);
                response = "{\"error\":{\"code\":\"INTERNAL\"}}";
            }
            JSObject out = new JSObject();
            out.put("raw", response);
            call.resolve(out);
        });
    }

    /** Minimal JSON string quoting — QR payloads are ASCII base64-ish, but stay safe. */
    private static String jsonQuote(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 2);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') sb.append('\\');
            if (c < 0x20) sb.append(String.format("\\u%04x", (int) c)); else sb.append(c);
        }
        return sb.append('"').toString();
    }
}
