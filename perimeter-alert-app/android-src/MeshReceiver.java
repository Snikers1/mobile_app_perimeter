package ru.perimeter.meshalert;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.util.Base64;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;

import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Принимает broadcast от приложения Meshtastic (com.geeksville.mesh.RECEIVED.TEXT_MESSAGE_APP)
 * и тестовые broadcast от adb. Если UI открыт — отдаёт текст в WebView через listener,
 * иначе кладёт в очередь SharedPreferences и показывает системное уведомление.
 */
public class MeshReceiver extends BroadcastReceiver {

    public interface Listener { void onMessage(String text); }
    public static volatile Listener listener;

    private static final String PREFS = "mesh_queue";
    private static final String KEY = "q";
    private static final String CHANNEL = "perimeter_alerts";
    private static final Pattern POS = Pattern.compile("T-\\d+");

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String text = extractText(intent);
        if (text == null || text.trim().isEmpty()) return;

        Listener l = listener;
        if (l != null) {            // приложение на экране
            l.onMessage(text);
            return;
        }
        store(ctx, text);           // фон: очередь + уведомление
        notifyUser(ctx, text);
    }

    // ---------- извлечение текста ----------
    static String extractText(Intent intent) {
        Bundle ex = intent.getExtras();
        if (ex == null) return null;

        // тестовый путь: --es b64 <base64 UTF-8> (удобно для adb, нет проблем с кавычками)
        String b64 = ex.getString("b64");
        if (b64 != null) {
            try { return new String(Base64.decode(b64, Base64.DEFAULT), StandardCharsets.UTF_8); }
            catch (IllegalArgumentException ignored) { }
        }

        String fallback = null;
        for (String k : ex.keySet()) {
            @SuppressWarnings("deprecation")
            Object v = ex.get(k);
            String s = null;
            if (v instanceof String) s = (String) v;
            else if (v instanceof byte[]) s = new String((byte[]) v, StandardCharsets.UTF_8);
            else if (v instanceof Parcelable) s = fromParcelable(v);   // DataPacket из Meshtastic
            if (s == null || s.trim().isEmpty()) continue;
            if (s.contains("Pos ") || s.contains("DRONE")) return s;
            if (fallback == null) fallback = s;
        }
        return fallback;
    }

    /** DataPacket Meshtastic: достаём payload рефлексией (bytes) без зависимости от их библиотеки. */
    private static String fromParcelable(Object p) {
        for (String name : new String[]{"getBytes", "getText", "getPayload"}) {
            try {
                Method m = p.getClass().getMethod(name);
                Object r = m.invoke(p);
                if (r instanceof byte[]) return new String((byte[]) r, StandardCharsets.UTF_8);
                if (r instanceof String) return (String) r;
            } catch (Exception ignored) { }
        }
        return null;
    }

    // ---------- очередь ----------
    private static void store(Context ctx, String text) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        synchronized (MeshReceiver.class) {
            try {
                JSONArray a = new JSONArray(sp.getString(KEY, "[]"));
                a.put(text);
                JSONArray cut = new JSONArray();
                for (int i = Math.max(0, a.length() - 200); i < a.length(); i++) cut.put(a.get(i));
                sp.edit().putString(KEY, cut.toString()).apply();
            } catch (Exception ignored) { }
        }
    }

    public static List<String> drain(Context ctx) {
        List<String> out = new ArrayList<>();
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        synchronized (MeshReceiver.class) {
            try {
                JSONArray a = new JSONArray(sp.getString(KEY, "[]"));
                for (int i = 0; i < a.length(); i++) out.add(a.getString(i));
            } catch (Exception ignored) { }
            sp.edit().remove(KEY).apply();
        }
        return out;
    }

    // ---------- уведомление ----------
    private static void notifyUser(Context ctx, String text) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Тревоги периметра", NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
        Matcher m = POS.matcher(text);
        String id = m.find() ? m.group() : "объект";
        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle("Объект в зоне: " + id)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setAutoCancel(true)
                .setContentIntent(pi);
        try { nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), b.build()); }
        catch (SecurityException ignored) { /* нет разрешения POST_NOTIFICATIONS */ }
    }
}
