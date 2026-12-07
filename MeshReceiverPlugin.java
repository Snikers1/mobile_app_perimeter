package ru.perimeter.meshalert;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Мост MeshReceiver -> JavaScript. Пока приложение на экране — события идут сразу, иначе копятся в очереди. */
@CapacitorPlugin(name = "MeshReceiver")
public class MeshReceiverPlugin extends Plugin {

    @Override
    public void load() {
        attach();
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
        }
    }

    private void attach() {
        MeshReceiver.listener = text -> {
            JSObject o = new JSObject();
            o.put("text", text);
            notifyListeners("meshMessage", o);
        };
    }

    @Override protected void handleOnResume() { attach(); }
    @Override protected void handleOnPause() { MeshReceiver.listener = null; }
    @Override protected void handleOnDestroy() { MeshReceiver.listener = null; }

    @PluginMethod
    public void drain(PluginCall call) {
        JSArray arr = new JSArray();
        for (String s : MeshReceiver.drain(getContext())) arr.put(s);
        JSObject r = new JSObject();
        r.put("messages", arr);
        call.resolve(r);
    }
}
