package vn.moneynote.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Nhắc lịch chạy cả khi app đang đóng: AlarmManager → thông báo. Tự đặt lại sau khi khởi động máy. */
public class ReminderReceiver extends BroadcastReceiver {
    static final String ACTION_FIRE = "vn.moneynote.app.REMINDER";

    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (ACTION_FIRE.equals(a)) {
            int id = intent.getIntExtra("id", 0);
            Notifs.post(c, Notifs.CH_REMIND, id, intent.getStringExtra("title"), intent.getStringExtra("body"), intent.getStringExtra("act"));
        } else {
            // BOOT_COMPLETED / cập nhật app: báo thức bị xoá, đặt lại từ danh sách đã lưu
            schedule(c, stored(c));
        }
    }

    static JSONArray stored(Context c) {
        try {
            return new JSONArray(CaptureStore.prefs(c).getString("reminders", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static PendingIntent pending(Context c, JSONObject r, int flags) {
        Intent i = new Intent(c, ReminderReceiver.class);
        i.setAction(ACTION_FIRE);
        i.putExtra("id", r.optInt("id"));
        i.putExtra("title", r.optString("title", "MoneyNote VN"));
        i.putExtra("body", r.optString("body", ""));
        i.putExtra("act", r.optString("action", "open"));
        return PendingIntent.getBroadcast(c, r.optInt("id"), i, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Huỷ toàn bộ nhắc cũ, đặt danh sách mới. */
    static int replace(Context c, JSONArray items) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        JSONArray old = stored(c);
        for (int i = 0; i < old.length(); i++) {
            JSONObject r = old.optJSONObject(i);
            if (r == null) continue;
            PendingIntent p = pending(c, r, PendingIntent.FLAG_NO_CREATE);
            if (p != null && am != null) {
                am.cancel(p);
                p.cancel();
            }
        }
        CaptureStore.prefs(c).edit().putString("reminders", items.toString()).apply();
        return schedule(c, items);
    }

    static int schedule(Context c, JSONArray items) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return 0;
        long now = System.currentTimeMillis();
        int n = 0;
        for (int i = 0; i < items.length(); i++) {
            JSONObject r = items.optJSONObject(i);
            if (r == null) continue;
            long at = r.optLong("at");
            if (at <= now) continue;
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(c, r, PendingIntent.FLAG_UPDATE_CURRENT));
            n++;
        }
        return n;
    }
}
