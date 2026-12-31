package vn.moneynote.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin riêng của bản APK (tự ghi giao dịch, nhắc lịch, widget, chụp hoá đơn, sao lưu)
        registerPlugin(MoneyNotePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        Notifs.ensureChannels(this);
    }
}
