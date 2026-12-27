package com.rythumitra.ai;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "VoiceBridge")
public class VoiceBridgePlugin extends Plugin {

    @PluginMethod
    public void getEnvironment(PluginCall call) {
        JSObject ret = new JSObject();
        boolean micGranted = ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean camGranted = ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;

        String webViewVersion = "unknown";
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PackageInfo pkg = WebView.getCurrentWebViewPackage();
                if (pkg != null && pkg.versionName != null) {
                    webViewVersion = pkg.versionName;
                }
            }
        } catch (Exception ignored) {
        }

        AudioManager am = (AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
        int musicVol = am != null ? am.getStreamVolume(AudioManager.STREAM_MUSIC) : -1;
        int musicMax = am != null ? am.getStreamMaxVolume(AudioManager.STREAM_MUSIC) : -1;

        ret.put("platform", "Android WebView");
        ret.put("webViewVersion", webViewVersion);
        ret.put("androidSdk", Build.VERSION.SDK_INT);
        ret.put("micGranted", micGranted);
        ret.put("cameraGranted", camGranted);
        ret.put("musicVolume", musicVol);
        ret.put("musicMaxVolume", musicMax);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestMicPermission(PluginCall call) {
        boolean micGranted = ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        if (micGranted) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        ActivityCompat.requestPermissions(
                getActivity(),
                new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA},
                1305
        );
        JSObject ret = new JSObject();
        ret.put("granted", false);
        ret.put("requested", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
