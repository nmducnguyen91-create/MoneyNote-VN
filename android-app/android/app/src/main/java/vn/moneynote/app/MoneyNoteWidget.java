package vn.moneynote.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

/** Widget màn hình chính: số dư, chi hôm nay / tháng, hạn thẻ gần nhất + nút ghi nhanh. */
public class MoneyNoteWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, build(c));
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, MoneyNoteWidget.class));
        if (ids != null && ids.length > 0) for (int id : ids) m.updateAppWidget(id, build(c));
    }

    static RemoteViews build(Context c) {
        SharedPreferences p = CaptureStore.prefs(c);
        boolean hide = p.getBoolean("w_hide", false);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_moneynote);
        v.setTextViewText(R.id.w_balance, hide ? "••••••" : p.getString("w_balance", "Mở app để cập nhật"));
        v.setTextViewText(R.id.w_today, "Hôm nay: " + (hide ? "••••" : p.getString("w_today", "—")));
        v.setTextViewText(R.id.w_month, "Tháng này: " + (hide ? "••••" : p.getString("w_month", "—")));
        v.setTextViewText(R.id.w_due, p.getString("w_due", ""));
        v.setTextViewText(R.id.w_updated, p.getString("w_updated", ""));
        v.setOnClickPendingIntent(R.id.w_root, Notifs.openPending(c, "open", 5001));
        v.setOnClickPendingIntent(R.id.w_add_out, Notifs.openPending(c, "add_out", 5002));
        v.setOnClickPendingIntent(R.id.w_add_in, Notifs.openPending(c, "add_in", 5003));
        v.setOnClickPendingIntent(R.id.w_scan, Notifs.openPending(c, "scan", 5004));
        return v;
    }
}
