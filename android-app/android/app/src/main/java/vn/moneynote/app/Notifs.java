package vn.moneynote.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/** Kênh thông báo + tạo Intent mở app với một "hành động" (thêm chi, chụp hoá đơn...). */
final class Notifs {
    static final String CH_CAPTURE = "mn_capture";
    static final String CH_REMIND = "mn_remind";
    static final String EXTRA_ACTION = "mn_action";
    static final int ID_CAPTURE = 4100;

    private Notifs() {}

    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel a = new NotificationChannel(CH_CAPTURE, "Giao dịch từ thông báo ngân hàng", NotificationManager.IMPORTANCE_DEFAULT);
        a.setDescription("Báo khi MoneyNote đọc được giao dịch mới cần xác nhận");
        nm.createNotificationChannel(a);
        NotificationChannel b = new NotificationChannel(CH_REMIND, "Nhắc hạn trả nợ, thẻ, ngân sách", NotificationManager.IMPORTANCE_HIGH);
        b.setDescription("Nhắc hạn trả nợ, hạn thanh toán thẻ tín dụng, ngân sách sắp vượt");
        nm.createNotificationChannel(b);
    }

    static Intent openIntent(Context c, String action) {
        Intent i = new Intent(c, MainActivity.class);
        i.setAction("vn.moneynote.app.ACTION_" + (action == null ? "OPEN" : action.toUpperCase()));
        if (action != null) i.putExtra(EXTRA_ACTION, action);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return i;
    }

    static PendingIntent openPending(Context c, String action, int req) {
        return PendingIntent.getActivity(c, req, openIntent(c, action),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void post(Context c, String channel, int id, String title, String body, String action) {
        ensureChannels(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, channel)
                .setSmallIcon(R.drawable.ic_stat_mn)
                .setColor(0xFF1D4F7A)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setPriority(CH_REMIND.equals(channel) ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
                .setContentIntent(openPending(c, action, id));
        try {
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException ignored) {
            // Chưa cấp quyền thông báo (Android 13+)
        }
    }
}
