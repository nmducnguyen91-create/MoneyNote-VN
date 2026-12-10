package vn.moneynote.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** Cầu nối JS ↔ Android cho các tính năng chỉ có ở bản APK. */
@CapacitorPlugin(
    name = "MoneyNote",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class MoneyNotePlugin extends Plugin {

    private static MoneyNotePlugin instance;
    private String pendingAction;
    private long pendingAmount;
    private File camFile;

    @Override
    public void load() {
        instance = this;
        Notifs.ensureChannels(getContext());
        Activity a = getActivity();
        if (a != null) {
            pendingAmount = a.getIntent() == null ? 0 : a.getIntent().getLongExtra("mn_amount", 0);
            pendingAction = actionOf(a.getIntent());
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        long amt = intent == null ? 0 : intent.getLongExtra("mn_amount", 0);
        String act = actionOf(intent);
        if (act == null) return;
        pendingAction = act;
        pendingAmount = amt;
        JSObject o = new JSObject();
        o.put("action", act);
        if (amt > 0) o.put("amount", amt);
        notifyListeners("action", o, true);
    }

    private static String actionOf(Intent i) {
        if (i == null) return null;
        String a = i.getStringExtra(Notifs.EXTRA_ACTION);
        if (a == null && i.getAction() != null && i.getAction().startsWith("vn.moneynote.app.ACTION_")) {
            a = i.getAction().substring("vn.moneynote.app.ACTION_".length()).toLowerCase();
        }
        if (a != null) i.removeExtra(Notifs.EXTRA_ACTION);
        return a == null || a.equals("open") ? null : a;
    }

    static void onCapture(JSONObject o) {
        MoneyNotePlugin p = instance;
        if (p == null) return;
        try {
            p.notifyListeners("capture", JSObject.fromJSONObject(o));
        } catch (Throwable ignored) {}
    }

    // ── Trạng thái & quyền ──
    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("listener", NotificationManagerCompat.getEnabledListenerPackages(c).contains(c.getPackageName()));
        r.put("notify", NotificationManagerCompat.from(c).areNotificationsEnabled());
        r.put("captureOn", CaptureStore.enabled(c));
        r.put("pending", CaptureStore.all(c).length());
        r.put("reminders", ReminderReceiver.stored(c).length());
        r.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(r);
    }

    @PluginMethod
    public void requestNotify(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            status(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "notifyPermCb");
    }

    @PermissionCallback
    private void notifyPermCb(PluginCall call) {
        status(call);
    }

    @PluginMethod
    public void openListenerSettings(PluginCall call) {
        Context c = getContext();
        Intent i;
        if (Build.VERSION.SDK_INT >= 30) {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS);
            i.putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                new ComponentName(c, BankNotificationListener.class).flattenToString());
        } else {
            i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            c.startActivity(i);
        } catch (ActivityNotFoundException e) {
            Intent j = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(j);
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context c = getContext();
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", c.getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        c.startActivity(i);
        call.resolve();
    }

    // ── Giao dịch đọc từ thông báo ──
    @PluginMethod
    public void getCaptures(PluginCall call) {
        JSObject r = new JSObject();
        r.put("items", CaptureStore.all(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void clearCaptures(PluginCall call) {
        JSArray ids = call.getArray("ids");
        Set<String> s = null;
        if (ids != null) {
            s = new HashSet<>();
            for (int i = 0; i < ids.length(); i++) s.add(ids.optString(i));
        }
        CaptureStore.remove(getContext(), s);
        if (CaptureStore.all(getContext()).length() == 0) NotificationManagerCompat.from(getContext()).cancel(Notifs.ID_CAPTURE);
        call.resolve();
    }

    @PluginMethod
    public void setCaptureOn(PluginCall call) {
        CaptureStore.prefs(getContext()).edit().putBoolean("capture_on", call.getBoolean("on", true)).apply();
        status(call);
    }

    // ── Nhắc lịch ──
    @PluginMethod
    public void setReminders(PluginCall call) {
        JSArray items = call.getArray("items");
        int n = ReminderReceiver.replace(getContext(), items == null ? new JSONArray() : items);
        JSObject r = new JSObject();
        r.put("scheduled", n);
        call.resolve(r);
    }

    @PluginMethod
    public void notifyNow(PluginCall call) {
        Notifs.post(getContext(), Notifs.CH_REMIND, call.getInt("id", 4200), call.getString("title", "MoneyNote VN"),
            call.getString("body", ""), call.getString("action", "open"));
        call.resolve();
    }

    static void onWidgetTx(JSONObject o) {
        MoneyNotePlugin p = instance;
        if (p == null) return;
        try {
            p.notifyListeners("widgetTx", JSObject.fromJSONObject(o));
        } catch (Throwable ignored) {}
    }

    // ── Widget bàn phím nhập nhanh ──
    @PluginMethod
    public void setKeypadData(PluginCall call) {
        JSObject d = call.getObject("data", new JSObject());
        CaptureStore.prefs(getContext()).edit().putString("kp_data", d.toString()).apply();
        KeypadWidget.updateAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getWidgetQueue(PluginCall call) {
        JSObject r = new JSObject();
        r.put("items", KeypadWidget.queue(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void clearWidgetQueue(PluginCall call) {
        JSArray ids = call.getArray("ids");
        Set<String> s = new HashSet<>();
        if (ids != null) for (int i = 0; i < ids.length(); i++) s.add(ids.optString(i));
        KeypadWidget.clearQueue(getContext(), s);
        KeypadWidget.updateAll(getContext());
        call.resolve();
    }

    // ── Widget ──
    @PluginMethod
    public void setWidget(PluginCall call) {
        CaptureStore.prefs(getContext()).edit()
            .putString("w_balance", call.getString("balance", "—"))
            .putString("w_today", call.getString("today", "—"))
            .putString("w_month", call.getString("month", "—"))
            .putString("w_due", call.getString("due", ""))
            .putString("w_updated", call.getString("updated", ""))
            .putBoolean("w_hide", call.getBoolean("hide", false))
            .apply();
        MoneyNoteWidget.updateAll(getContext());
        call.resolve();
    }

    // ── Mở app từ lối tắt / widget / thông báo ──
    @PluginMethod
    public void consumeAction(PluginCall call) {
        JSObject r = new JSObject();
        r.put("action", pendingAction);
        if (pendingAmount > 0) r.put("amount", pendingAmount);
        pendingAction = null;
        pendingAmount = 0;
        call.resolve(r);
    }

    // ── Chụp / chọn ảnh hoá đơn + đọc chữ trên máy (ML Kit) ──
    @PluginMethod
    public void takePhoto(PluginCall call) {
        Context c = getContext();
        boolean gallery = "gallery".equals(call.getString("source", "camera"));
        Intent i;
        if (gallery) {
            i = new Intent(Intent.ACTION_GET_CONTENT);
            i.setType("image/*");
            i.addCategory(Intent.CATEGORY_OPENABLE);
        } else {
            try {
                camFile = new File(c.getCacheDir(), "receipt_cam.jpg");
                if (camFile.exists()) camFile.delete();
                Uri out = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", camFile);
                i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                i.putExtra(MediaStore.EXTRA_OUTPUT, out);
                i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception e) {
                call.reject("Không mở được camera: " + e.getMessage());
                return;
            }
        }
        try {
            startActivityForResult(call, i, "photoResult");
        } catch (ActivityNotFoundException e) {
            call.reject("Máy không có ứng dụng camera / thư viện ảnh");
        }
    }

    @ActivityCallback
    private void photoResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("cancel");
            return;
        }
        Uri uri;
        if (result.getData() != null && result.getData().getData() != null) uri = result.getData().getData();
        else if (camFile != null && camFile.exists()) uri = Uri.fromFile(camFile);
        else {
            call.reject("Không nhận được ảnh");
            return;
        }
        Bitmap bmp;
        try {
            bmp = loadScaled(uri, 1600);
        } catch (Exception e) {
            call.reject("Không đọc được ảnh: " + e.getMessage());
            return;
        }
        if (bmp == null) {
            call.reject("Không đọc được ảnh");
            return;
        }
        final Bitmap img = bmp;
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        img.compress(Bitmap.CompressFormat.JPEG, 72, bo);
        final String b64 = Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP);
        TextRecognizer rec = TextRecognition.getClient(new TextRecognizerOptions.Builder().build());
        rec.process(InputImage.fromBitmap(img, 0))
            .addOnSuccessListener(t -> {
                JSObject r = new JSObject();
                r.put("base64", b64);
                r.put("text", t.getText());
                JSArray lines = new JSArray();
                for (Text.TextBlock b : t.getTextBlocks()) {
                    for (Text.Line l : b.getLines()) {
                        Rect bb = l.getBoundingBox();
                        JSObject o = new JSObject();
                        o.put("t", l.getText());
                        if (bb != null) {
                            o.put("x", bb.left);
                            o.put("y", bb.top);
                            o.put("w", bb.width());
                            o.put("h", bb.height());
                        }
                        lines.put(o);
                    }
                }
                r.put("lines", lines);
                r.put("width", img.getWidth());
                call.resolve(r);
                rec.close();
            })
            .addOnFailureListener(e -> {
                JSObject r = new JSObject();
                r.put("base64", b64);
                r.put("text", "");
                r.put("lines", new JSArray());
                r.put("ocrError", String.valueOf(e.getMessage()));
                call.resolve(r);
                rec.close();
            });
    }

    private Bitmap loadScaled(Uri uri, int max) throws IOException {
        ContentResolver cr = getContext().getContentResolver();
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream in = cr.openInputStream(uri)) {
            BitmapFactory.decodeStream(in, null, o);
        }
        int s = 1;
        while (Math.max(o.outWidth, o.outHeight) / (s * 2) >= max) s *= 2;
        BitmapFactory.Options o2 = new BitmapFactory.Options();
        o2.inSampleSize = s;
        Bitmap b;
        try (InputStream in = cr.openInputStream(uri)) {
            b = BitmapFactory.decodeStream(in, null, o2);
        }
        if (b == null) return null;
        int rot = 0;
        try (InputStream in = cr.openInputStream(uri)) {
            if (in != null) {
                int ori = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                if (ori == ExifInterface.ORIENTATION_ROTATE_90) rot = 90;
                else if (ori == ExifInterface.ORIENTATION_ROTATE_180) rot = 180;
                else if (ori == ExifInterface.ORIENTATION_ROTATE_270) rot = 270;
            }
        } catch (Exception ignored) {}
        float sc = Math.min(1f, (float) max / Math.max(b.getWidth(), b.getHeight()));
        if (rot != 0 || sc < 1f) {
            Matrix m = new Matrix();
            if (sc < 1f) m.postScale(sc, sc);
            if (rot != 0) m.postRotate(rot);
            Bitmap r = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
            if (r != b) b.recycle();
            b = r;
        }
        return b;
    }

    // ── Sao lưu tự động vào Tải xuống/MoneyNote ──
    private static final String BK_DIR = Environment.DIRECTORY_DOWNLOADS + "/MoneyNote/";

    @PluginMethod
    public void saveBackup(PluginCall call) {
        String name = call.getString("name", "moneynote-backup.json");
        String data = call.getString("data", "");
        int keep = call.getInt("keep", 14);
        String prefix = call.getString("prefix", "moneynote-auto-");
        byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
        Context c = getContext();
        try {
            JSObject r = new JSObject();
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = c.getContentResolver();
                Uri col = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                Uri target = null;
                try (Cursor cu = cr.query(col, new String[] { MediaStore.MediaColumns._ID },
                        MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?",
                        new String[] { name, BK_DIR }, null)) {
                    if (cu != null && cu.moveToFirst()) target = ContentUris.withAppendedId(col, cu.getLong(0));
                }
                if (target == null) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, BK_DIR);
                    target = cr.insert(col, v);
                }
                if (target == null) throw new IOException("Không tạo được file trong Tải xuống");
                try (OutputStream os = cr.openOutputStream(target, "wt")) {
                    if (os == null) throw new IOException("Không ghi được file");
                    os.write(bytes);
                }
                // Giữ lại `keep` bản tự động mới nhất
                try (Cursor cu = cr.query(col, new String[] { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME },
                        MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?",
                        new String[] { BK_DIR, prefix + "%" }, MediaStore.MediaColumns.DISPLAY_NAME + " DESC")) {
                    int idx = 0;
                    while (cu != null && cu.moveToNext()) {
                        if (++idx > keep) {
                            try {
                                cr.delete(ContentUris.withAppendedId(col, cu.getLong(0)), null, null);
                            } catch (Exception ignored) {}
                        }
                    }
                }
                r.put("path", "Tải xuống/MoneyNote/" + name);
            } else {
                File dir = new File(c.getExternalFilesDir(null), "backups");
                if (!dir.exists() && !dir.mkdirs()) throw new IOException("Không tạo được thư mục sao lưu");
                File f = new File(dir, name);
                try (FileOutputStream fo = new FileOutputStream(f)) {
                    fo.write(bytes);
                }
                File[] all = dir.listFiles((d, n) -> n.startsWith(prefix));
                if (all != null && all.length > keep) {
                    Arrays.sort(all, (x, y) -> y.getName().compareTo(x.getName()));
                    for (int i = keep; i < all.length; i++) all[i].delete();
                }
                r.put("path", f.getAbsolutePath());
            }
            r.put("bytes", bytes.length);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Sao lưu lỗi: " + e.getMessage());
        }
    }
}
