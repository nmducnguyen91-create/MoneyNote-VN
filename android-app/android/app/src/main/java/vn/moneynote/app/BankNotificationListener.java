package vn.moneynote.app;

import android.app.Notification;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Đọc thông báo biến động số dư từ app ngân hàng / ví điện tử / Gmail.
 * Chỉ lưu tạm trên máy để người dùng xác nhận trong MoneyNote, không gửi đi đâu.
 */
public class BankNotificationListener extends NotificationListenerService {

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            handle(sbn);
        } catch (Throwable ignored) {
            // Không bao giờ để lỗi đọc thông báo làm sập dịch vụ
        }
    }

    private void handle(StatusBarNotification sbn) throws JSONException {
        Context c = getApplicationContext();
        if (sbn == null || !CaptureStore.enabled(c)) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;
        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        if ((n.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;
        Bundle ex = n.extras;
        if (ex == null) return;

        String title = str(ex.getCharSequence(Notification.EXTRA_TITLE));
        String body = str(ex.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (body.isEmpty()) body = str(ex.getCharSequence(Notification.EXTRA_TEXT));
        CharSequence[] lines = ex.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
        if (body.isEmpty() && lines != null) {
            StringBuilder sb = new StringBuilder();
            for (CharSequence l : lines) sb.append(l).append('\n');
            body = sb.toString().trim();
        }
        String full = (title + "\n" + body).trim();
        String src = CaptureStore.classify(pkg, full);
        if (src == null) return;
        if (CaptureStore.seen(c, pkg + "|" + CaptureStore.norm(body))) return;

        JSONObject o = new JSONObject();
        o.put("id", pkg + ":" + sbn.getPostTime() + ":" + Math.abs(body.hashCode()));
        o.put("pkg", pkg);
        o.put("app", label(pkg, ex));
        o.put("title", title);
        o.put("text", body);
        o.put("time", sbn.getPostTime());
        o.put("src", src);
        int count = CaptureStore.add(c, o);

        MoneyNotePlugin.onCapture(o);
        String head = count > 1 ? count + " giao dịch chờ xác nhận" : "Có giao dịch mới chờ xác nhận";
        String snip = body.length() > 140 ? body.substring(0, 140) + "…" : body;
        Notifs.post(c, Notifs.CH_CAPTURE, Notifs.ID_CAPTURE, head, o.optString("app") + ": " + snip + "\nChạm để ghi vào MoneyNote", "captures");
    }

    private String label(String pkg, Bundle ex) {
        try {
            Object ai = ex.get("android.appInfo");
            PackageManager pm = getPackageManager();
            if (ai instanceof ApplicationInfo) {
                CharSequence l = ((ApplicationInfo) ai).loadLabel(pm);
                if (l != null && l.length() > 0 && !l.toString().equals(pkg)) return l.toString();
            }
            CharSequence l = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0));
            if (l != null && l.length() > 0) return l.toString();
        } catch (Throwable ignored) {}
        if (CaptureStore.isMail(pkg)) return "Email";
        return pkg;
    }

    private static String str(CharSequence s) {
        return s == null ? "" : s.toString().trim();
    }
}
