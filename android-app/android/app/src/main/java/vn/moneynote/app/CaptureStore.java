package vn.moneynote.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.text.Normalizer;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Lưu tạm giao dịch đọc từ thông báo (chờ người dùng xác nhận trong app) và bộ lọc tin biến động số dư. */
final class CaptureStore {
    static final String PREFS = "mn_native";
    private CaptureStore() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean enabled(Context c) {
        return prefs(c).getBoolean("capture_on", true);
    }

    static synchronized JSONArray all(Context c) {
        try {
            return new JSONArray(prefs(c).getString("captures", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static synchronized int add(Context c, JSONObject o) {
        JSONArray a = all(c);
        a.put(o);
        while (a.length() > 100) a.remove(0);
        prefs(c).edit().putString("captures", a.toString()).apply();
        return a.length();
    }

    static synchronized void remove(Context c, Set<String> ids) {
        JSONArray a = all(c), out = new JSONArray();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && (ids == null || !ids.contains(o.optString("id")))) out.put(o);
        }
        prefs(c).edit().putString("captures", out.toString()).apply();
    }

    /** true nếu tin này đã gặp trong 2 ngày qua (app ngân hàng hay đăng lại cùng một thông báo). */
    static synchronized boolean seen(Context c, String key) {
        long now = System.currentTimeMillis();
        JSONObject s;
        try {
            s = new JSONObject(prefs(c).getString("seen", "{}"));
        } catch (JSONException e) {
            s = new JSONObject();
        }
        Iterator<String> it = s.keys();
        while (it.hasNext()) {
            String k = it.next();
            if (now - s.optLong(k) > 2 * 86400000L) it.remove();
        }
        boolean hit = s.has(key);
        try {
            s.put(key, now);
        } catch (JSONException ignored) {}
        prefs(c).edit().putString("seen", s.toString()).apply();
        return hit;
    }

    // ── Bộ lọc ──
    static String norm(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return n.replace('đ', 'd').replace('Đ', 'D').toLowerCase(Locale.ROOT);
    }

    private static final String[] BANK_TOKENS = {
        "bank", "vcb", "vietcombank", "vietinbank", "ipay", "bidv", "techcombank", "tcb", "mbmobile", "mbbank", "com.mb",
        "acb", "vpbank", "vpb", "tpb", "tpbank", "sacombank", "agribank", "hdbank", "vib", "msb", "shb", "ocb",
        "seabank", "eximbank", "lpbank", "lienviet", "namabank", "kienlong", "bacabank", "pvcom", "abbank", "scb",
        "vietbank", "ncb", "baoviet", "cake", "timo", "lion", "momo", "zalopay", "vtpay", "vnpay", "shopeepay",
        "vikki", "ubank", "pgbank", "saigonbank", "gpbank", "oceanbank", "cimb", "hsbc", "shinhan", "woori", "uob", "standardchartered"
    };
    private static final Set<String> MAIL = Set.of(
        "com.google.android.gm", "com.microsoft.office.outlook", "com.samsung.android.email.provider",
        "com.yahoo.mobile.client.android.mail", "ch.protonmail.android", "com.android.email", "com.google.android.gm.lite");
    private static final Set<String> CHAT = Set.of(
        "com.zing.zalo", "com.facebook.orca", "com.facebook.katana", "org.telegram.messenger", "com.whatsapp",
        "com.viber.voip", "com.facebook.mlite", "com.skype.raider", "com.discord", "com.instagram.android");

    private static final Pattern AMOUNT = Pattern.compile("\\d{1,3}(?:[.,]\\d{3})+|\\d{4,}\\s?(?:vnd|d|dong)\\b");
    private static final Pattern SIGNED = Pattern.compile("(?:^|[\\s:|(=])[+-]\\s?\\d{1,3}(?:[.,]\\d{3})+");
    private static final Pattern BANKWORD = Pattern.compile(
        "so du|\\bsd\\b|bien dong|giao dich|\\bgd\\b|ghi no|ghi co|\\bps\\b|tai khoan|\\btk\\b|so tien|thanh toan|chuyen tien|nhan tien|da nhan|da chuyen|chuyen khoan|the tin dung|\\bthe\\b|vnd");
    private static final Pattern STRONG = Pattern.compile("so du|bien dong|giao dich|ghi no|ghi co|so tien|\\bsd\\b|\\bgd\\b");
    private static final Pattern SKIP = Pattern.compile(
        "\\botp\\b|ma xac (thuc|nhan)|mat khau|khuyen mai|uu dai|giam gia|voucher|qua tang|dang nhap|smart ?otp|hoan tat dang ky");

    static boolean isMail(String pkg) { return MAIL.contains(pkg); }

    static boolean isBank(String pkg) {
        String p = pkg.toLowerCase(Locale.ROOT);
        for (String t : BANK_TOKENS) if (p.contains(t)) return true;
        return false;
    }

    /** Trả về nguồn ("bank" | "mail" | "other") nếu thông báo trông giống tin biến động số dư, ngược lại null. */
    static String classify(String pkg, String text) {
        if (pkg == null || CHAT.contains(pkg)) return null;
        String n = norm(text);
        if (n.length() < 12 || SKIP.matcher(n).find()) return null;
        if (!AMOUNT.matcher(n).find()) return null;
        boolean signed = SIGNED.matcher(n).find();
        if (isMail(pkg)) return STRONG.matcher(n).find() ? "mail" : null;
        if (isBank(pkg)) return (signed || BANKWORD.matcher(n).find()) ? "bank" : null;
        return (signed && STRONG.matcher(n).find()) ? "other" : null;
    }
}
