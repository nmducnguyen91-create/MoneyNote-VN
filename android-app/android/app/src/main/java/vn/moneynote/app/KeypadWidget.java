package vn.moneynote.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import android.widget.Toast;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Widget nhập nhanh kiểu bàn phím: Khoản chi / Khoản thu / Vay-Nợ, 4 danh mục hay dùng, chọn ví,
 * gõ số tiền rồi Lưu. Giao dịch vào hàng chờ trên máy và được ghi vào sổ ngay khi app mở (hoặc đang chạy).
 * Danh mục, ví, khoản nợ do app gửi xuống qua MoneyNotePlugin.setKeypadData.
 */
public class KeypadWidget extends AppWidgetProvider {
    static final String ACT = "vn.moneynote.app.KEYPAD";
    private static final String[] TABS = { "out", "in", "debt" };
    private static final int[] TAB_IDS = { R.id.t_out, R.id.t_in, R.id.t_debt };
    private static final int[] CAT_IDS = { R.id.c0, R.id.c1, R.id.c2, R.id.c3 };
    private static final int[] CAT_ICON = { R.id.ci0, R.id.ci1, R.id.ci2, R.id.ci3 };
    private static final int[] CAT_LBL = { R.id.cl0, R.id.cl1, R.id.cl2, R.id.cl3 };
    private static final int[] ACC_IDS = { R.id.acc0, R.id.acc1, R.id.acc2, R.id.acc3, R.id.acc4 };
    private static final int[] ACC_IC = { R.id.acci0, R.id.acci1, R.id.acci2, R.id.acci3, R.id.acci4 };
    private static final int[] ACC_LBL = { R.id.accl0, R.id.accl1, R.id.accl2, R.id.accl3, R.id.accl4 };
    private static final String[] KEYS = { "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "dot", "del", "clr", "save", "+", "-", "*", "/", "eq" };
    private static final int[] KEY_IDS = { R.id.k0, R.id.k1, R.id.k2, R.id.k3, R.id.k4, R.id.k5, R.id.k6, R.id.k7, R.id.k8, R.id.k9,
        R.id.k000, R.id.kdot, R.id.kdel, R.id.kclr, R.id.ksave,
        R.id.kadd, R.id.ksub, R.id.kmul, R.id.kdiv, R.id.keq };

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, build(c));
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, KeypadWidget.class));
        if (ids != null) for (int id : ids) m.updateAppWidget(id, build(c));
    }

    private static PendingIntent press(Context c, String key, int req) {
        Intent i = new Intent(c, KeypadWidget.class);
        i.setAction(ACT);
        i.putExtra("k", key);
        return PendingIntent.getBroadcast(c, 6000 + req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static JSONObject data(Context c) {
        try {
            return new JSONObject(CaptureStore.prefs(c).getString("kp_data", "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static JSONArray list(JSONObject d, String flow) {
        JSONArray a = d.optJSONArray(flow);
        return a == null ? new JSONArray() : a;
    }

    static String fmt(long v) {
        return String.format(Locale.US, "%,d", v).replace(',', '.');
    }

    private static boolean isOp(char ch) { return ch == '+' || ch == '-' || ch == '*' || ch == '/'; }

    /** Tính biểu thức kiểu máy tính (× ÷ trước, + − sau). Trả về NaN nếu chưa hợp lệ. */
    static double eval(String s) {
        if (s == null || s.isEmpty()) return 0;
        java.util.ArrayList<Double> nums = new java.util.ArrayList<>();
        java.util.ArrayList<Character> ops = new java.util.ArrayList<>();
        StringBuilder cur = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (isOp(ch)) {
                if (cur.length() == 0) return Double.NaN;
                nums.add(Double.parseDouble(cur.toString()));
                ops.add(ch);
                cur.setLength(0);
            } else cur.append(ch);
        }
        if (cur.length() == 0 || cur.toString().equals(".")) {
            if (!ops.isEmpty()) ops.remove(ops.size() - 1); // bỏ phép tính đang gõ dở ở cuối
            else return 0;
        } else nums.add(Double.parseDouble(cur.toString()));
        // × ÷ trước
        for (int i = 0; i < ops.size(); ) {
            char o = ops.get(i);
            if (o == '*' || o == '/') {
                double b = nums.get(i + 1);
                if (o == '/' && b == 0) return Double.NaN;
                nums.set(i, o == '*' ? nums.get(i) * b : nums.get(i) / b);
                nums.remove(i + 1);
                ops.remove(i);
            } else i++;
        }
        double r = nums.get(0);
        for (int i = 0; i < ops.size(); i++) r = ops.get(i) == '+' ? r + nums.get(i + 1) : r - nums.get(i + 1);
        return r;
    }

    private static long amountOf(String s) {
        try {
            double v = eval(s);
            return Double.isNaN(v) ? 0 : Math.round(v);
        } catch (Exception e) {
            return 0;
        }
    }

    private static String num(String n) {
        if (n.isEmpty()) return "";
        int dot = n.indexOf('.');
        String ip = dot < 0 ? n : n.substring(0, dot);
        String head;
        try {
            head = ip.isEmpty() ? "0" : fmt(Long.parseLong(ip));
        } catch (NumberFormatException e) {
            head = ip;
        }
        return dot < 0 ? head : head + "," + n.substring(dot + 1);
    }

    /** Biểu thức để hiển thị: 120.000 + 35.000 × 2 */
    private static String pretty(String s) {
        StringBuilder out = new StringBuilder(), cur = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (isOp(ch)) {
                out.append(num(cur.toString())).append(' ').append(ch == '*' ? '×' : ch == '/' ? '÷' : ch == '-' ? '−' : '+').append(' ');
                cur.setLength(0);
            } else cur.append(ch);
        }
        return out.append(num(cur.toString())).toString().trim();
    }

    private static boolean hasOp(String s) {
        for (int i = 1; i < s.length(); i++) if (isOp(s.charAt(i))) return true;
        return false;
    }

    /** Icon vector cùng bộ SVG với app (res/drawable/ic_cat_<tên>.xml). */
    private static int icon(Context c, String key) {
        int id = c.getResources().getIdentifier("ic_cat_" + key.replaceAll("[^a-z0-9_]", ""), "drawable", c.getPackageName());
        return id != 0 ? id : R.drawable.ic_cat_clip;
    }

    static RemoteViews build(Context c) {
        SharedPreferences p = CaptureStore.prefs(c);
        JSONObject d = data(c);
        String flow = p.getString("kp_flow", "out");
        int cat = p.getInt("kp_cat_" + flow, 0);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_keypad);

        for (int i = 0; i < TABS.length; i++) {
            v.setInt(TAB_IDS[i], "setBackgroundResource", TABS[i].equals(flow) ? R.drawable.kp_tab_sel : R.drawable.kp_tab_off);
            v.setOnClickPendingIntent(TAB_IDS[i], press(c, "tab:" + TABS[i], 40 + i));
        }
        JSONArray cats = list(d, flow);
        // Màu giống app: chi đỏ, thu xanh lá, nợ xanh navy; danh mục đang chọn tô đặc, icon trắng
        int fg = "in".equals(flow) ? 0xFF1C7947 : "debt".equals(flow) ? 0xFF1D4F7A : 0xFFB03A2E;
        int bg = "in".equals(flow) ? R.drawable.kp_cat_in : "debt".equals(flow) ? R.drawable.kp_cat_debt : R.drawable.kp_cat_out;
        int bgSel = "in".equals(flow) ? R.drawable.kp_cat_in_sel : "debt".equals(flow) ? R.drawable.kp_cat_debt_sel : R.drawable.kp_cat_out_sel;
        for (int i = 0; i < 4; i++) {
            JSONObject o = cats.optJSONObject(i);
            if (o == null) {
                v.setImageViewResource(CAT_ICON[i], android.R.color.transparent);
                v.setTextViewText(CAT_LBL[i], i == 0 && "debt".equals(flow) ? "Chưa có nợ" : "");
                v.setInt(CAT_ICON[i], "setBackgroundResource", R.drawable.kp_cat);
                continue;
            }
            boolean sel = i == cat;
            v.setImageViewResource(CAT_ICON[i], icon(c, o.optString("k", "clip")));
            v.setInt(CAT_ICON[i], "setColorFilter", sel ? 0xFFFFFFFF : fg);
            v.setTextViewText(CAT_LBL[i], o.optString("n"));
            v.setInt(CAT_ICON[i], "setBackgroundResource", sel ? bgSel : bg);
            v.setOnClickPendingIntent(CAT_IDS[i], press(c, "cat:" + i, 50 + i));
        }

        // Tài khoản / thẻ: tối đa 5 nút, nút đang chọn tô navy
        JSONArray accts = d.optJSONArray("accts");
        int na = accts == null ? 0 : Math.min(accts.length(), ACC_IDS.length);
        int ai = na == 0 ? 0 : p.getInt("kp_acct", 0) % na;
        for (int i = 0; i < ACC_IDS.length; i++) {
            JSONObject a = i < na ? accts.optJSONObject(i) : null;
            if (a == null) {
                v.setViewVisibility(ACC_IDS[i], i == 0 && na == 0 ? android.view.View.VISIBLE : android.view.View.GONE);
                if (i == 0 && na == 0) {
                    v.setTextViewText(ACC_LBL[0], "Mở app để tải tài khoản");
                    v.setViewVisibility(ACC_IC[0], android.view.View.GONE);
                }
                continue;
            }
            boolean sel = i == ai;
            String t = a.optString("t");
            v.setViewVisibility(ACC_IDS[i], android.view.View.VISIBLE);
            v.setViewVisibility(ACC_IC[i], android.view.View.VISIBLE);
            v.setImageViewResource(ACC_IC[i], "credit".equals(t) ? R.drawable.ic_cat_card : "cash".equals(t) ? R.drawable.ic_cat_wallet : R.drawable.ic_cat_bank);
            v.setInt(ACC_IC[i], "setColorFilter", sel ? 0xFFFFFFFF : 0xFF1D4F7A);
            v.setTextViewText(ACC_LBL[i], a.optString("s", a.optString("n")));
            v.setTextColor(ACC_LBL[i], sel ? 0xFFFFFFFF : 0xFF14213A);
            v.setInt(ACC_IDS[i], "setBackgroundResource", sel ? R.drawable.kp_acc_on : R.drawable.kp_acc_off);
            v.setOnClickPendingIntent(ACC_IDS[i], press(c, "acct:" + i, 70 + i));
        }
        String ex = p.getString("kp_amt", "");
        String status = p.getString("kp_status", "");
        v.setTextColor(R.id.k_expr, status.startsWith("✓") ? 0xFF1E9E5A : status.isEmpty() ? 0xFF6B7A90 : 0xFFB03A2E);
        if (hasOp(ex)) {
            v.setTextColor(R.id.k_expr, 0xFF6B7A90);
            v.setTextViewText(R.id.k_expr, pretty(ex));
            long res = amountOf(ex);
            v.setTextViewText(R.id.k_amt, "= " + (res < 0 ? "−" : "") + fmt(Math.abs(res)));
        } else {
            v.setTextViewText(R.id.k_expr, status);
            v.setTextViewText(R.id.k_amt, ex.isEmpty() ? "0" : pretty(ex));
        }
        v.setTextColor(R.id.k_amt, "in".equals(flow) ? 0xFF1E9E5A : 0xFF14213A);
        for (int i = 0; i < KEYS.length; i++) v.setOnClickPendingIntent(KEY_IDS[i], press(c, KEYS[i], i));
        // "Xem thêm": mở thẳng form thêm giao dịch trong app (kèm số tiền đang gõ)
        Intent open = Notifs.openIntent(c, "in".equals(flow) ? "add_in" : "add_out");
        long typed = amountOf(p.getString("kp_amt", ""));
        if (typed > 0) open.putExtra("mn_amount", typed);
        v.setOnClickPendingIntent(R.id.c_more, PendingIntent.getActivity(c, 5010, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }

    static synchronized JSONArray queue(Context c) {
        try {
            return new JSONArray(CaptureStore.prefs(c).getString("kp_queue", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    static synchronized void clearQueue(Context c, java.util.Set<String> ids) {
        JSONArray q = queue(c), out = new JSONArray();
        for (int i = 0; i < q.length(); i++) {
            JSONObject o = q.optJSONObject(i);
            if (o != null && ids != null && !ids.contains(o.optString("id"))) out.put(o);
        }
        CaptureStore.prefs(c).edit().putString("kp_queue", out.toString()).apply();
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        super.onReceive(c, intent);
        if (intent == null || !ACT.equals(intent.getAction())) return;
        String k = intent.getStringExtra("k");
        if (k == null) return;
        SharedPreferences p = CaptureStore.prefs(c);
        SharedPreferences.Editor e = p.edit();
        String flow = p.getString("kp_flow", "out");
        String amt = p.getString("kp_amt", "");
        e.putString("kp_status", "");

        if (k.startsWith("tab:")) {
            e.putString("kp_flow", k.substring(4));
        } else if (k.startsWith("cat:")) {
            e.putInt("kp_cat_" + flow, Integer.parseInt(k.substring(4)));
        } else if (k.startsWith("acct:")) {
            e.putInt("kp_acct", Integer.parseInt(k.substring(5)));
        } else if (k.equals("del")) {
            e.putString("kp_amt", amt.isEmpty() ? "" : amt.substring(0, amt.length() - 1));
        } else if (k.equals("clr")) {
            e.putString("kp_amt", "");
        } else if (k.equals("dot")) {
            String last = lastNum(amt);
            if (!last.contains(".")) e.putString("kp_amt", amt + (last.isEmpty() ? "0." : "."));
        } else if (k.length() == 1 && isOp(k.charAt(0))) {
            if (amt.isEmpty()) { /* chưa có số */ }
            else if (isOp(amt.charAt(amt.length() - 1))) e.putString("kp_amt", amt.substring(0, amt.length() - 1) + k);
            else e.putString("kp_amt", amt + k);
        } else if (k.equals("eq")) {
            double r = eval(amt);
            if (Double.isNaN(r)) e.putString("kp_status", "Phép tính chưa hợp lệ");
            else e.putString("kp_amt", r <= 0 ? "" : String.valueOf(Math.round(r)));
        } else if (k.equals("save")) {
            save(c, p, e, flow, amt);
        } else if (k.matches("\\d+")) {
            String last = lastNum(amt);
            String base = amt.substring(0, amt.length() - last.length());
            String nl = last.equals("0") ? k : last + k;
            if (nl.startsWith("000")) nl = "0";
            int dot = nl.indexOf('.');
            String ip = dot < 0 ? nl : nl.substring(0, dot);
            if (ip.replaceFirst("^0+", "").length() <= 12 && amt.length() < 60) e.putString("kp_amt", base + nl);
        }
        e.apply();
        updateAll(c);
    }

    private static String lastNum(String s) {
        int i = s.length();
        while (i > 0 && !isOp(s.charAt(i - 1))) i--;
        return s.substring(i);
    }

    private static void save(Context c, SharedPreferences p, SharedPreferences.Editor e, String flow, String amt) {
        long v = amountOf(amt);
        if (v <= 0) {
            e.putString("kp_status", hasOp(amt) ? "Kết quả phải lớn hơn 0" : "Nhập số tiền trước khi Lưu");
            return;
        }
        JSONObject d = data(c);
        JSONArray cats = list(d, flow);
        JSONObject cat = cats.optJSONObject(Math.min(p.getInt("kp_cat_" + flow, 0), Math.max(0, cats.length() - 1)));
        if (cat == null) {
            e.putString("kp_status", "debt".equals(flow) ? "Chưa có khoản nợ nào" : "Mở app một lần để tải danh mục");
            return;
        }
        JSONArray accts = d.optJSONArray("accts");
        int na = accts == null ? 0 : Math.min(accts.length(), ACC_IDS.length);
        JSONObject a = na == 0 ? null : accts.optJSONObject(p.getInt("kp_acct", 0) % na);
        try {
            JSONObject o = new JSONObject();
            o.put("id", "w" + System.currentTimeMillis());
            o.put("flow", "in".equals(flow) ? "in" : "out");
            o.put("amount", v);
            o.put("category", "debt".equals(flow) ? "Trả nợ" : cat.optString("n"));
            if ("debt".equals(flow)) {
                o.put("debtId", cat.optString("id"));
                o.put("desc", "Trả nợ · " + cat.optString("n"));
            }
            if (a != null) o.put("account", a.optString("id"));
            o.put("date", new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date()));
            o.put("time", System.currentTimeMillis());
            JSONArray q = queue(c);
            q.put(o);
            p.edit().putString("kp_queue", q.toString()).apply();
            MoneyNotePlugin.onWidgetTx(o);
        } catch (JSONException ex) {
            e.putString("kp_status", "Lỗi lưu: " + ex.getMessage());
            return;
        }
        String sign = "in".equals(flow) ? "+" : "−";
        String msg = "✓ " + sign + fmt(v) + " · " + cat.optString("n") + (a != null ? " · " + a.optString("s", a.optString("n")) : "");
        e.putString("kp_amt", "");
        e.putString("kp_status", msg);
        try {
            Toast.makeText(c, msg + " – đã lưu", Toast.LENGTH_SHORT).show();
        } catch (Throwable ignored) {}
    }
}
