package com.rythumitra.ai;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OnDeviceOnnxPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
