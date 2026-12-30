package com.boothledger.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.UUID;

/** Standalone native host. All records remain in the trusted local WebView. */
public final class MainActivity extends Activity {
    private static final String LOCAL="https://appassets.androidplatform.net/app/index.html";
    private static final int CHOOSER=701;
    private FrameLayout root;
    private WebView dashboard;
    private ValueCallback<Uri[]> chooser;
    private PortalConnector portal;
    private final NativeBridge bridge=new NativeBridge();

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled(false);
        root=new FrameLayout(this);
        dashboard=new WebView(this);
        dashboard.getSettings().setJavaScriptEnabled(true);
        dashboard.getSettings().setDomStorageEnabled(true);
        dashboard.getSettings().setAllowFileAccess(false);
        dashboard.getSettings().setAllowContentAccess(true); // User-selected document URIs from the system file picker.
        dashboard.getSettings().setSaveFormData(false);
        dashboard.getSettings().setSupportMultipleWindows(false);
        dashboard.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        dashboard.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        dashboard.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){return !LOCAL.equals(request.getUrl().toString())||!request.isForMainFrame();}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request){
                if("GET".equals(request.getMethod())&&LOCAL.equals(request.getUrl().toString())){
                    try{return new WebResourceResponse("text/html","UTF-8",getAssets().open("index.html"));}catch(Exception ignored){}
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedSslError(WebView v,android.webkit.SslErrorHandler handler,android.net.http.SslError error){handler.cancel();}
        });
        dashboard.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(chooser!=null)chooser.onReceiveValue(null);
                chooser=callback;
                try{
                    Intent intent=params.createIntent();
                    startActivityForResult(intent,CHOOSER);
                    return true;
                }catch(Exception ex){chooser.onReceiveValue(null);chooser=null;return true;}
            }
        });
        dashboard.addJavascriptInterface(bridge,"BoothNative");
        root.addView(dashboard,new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        dashboard.loadUrl(LOCAL);
    }
    @Override protected void onActivityResult(int request,int result,Intent intent) {
        super.onActivityResult(request,result,intent);
        if(request==CHOOSER&&chooser!=null){
            chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,intent));chooser=null;
        }
    }
    @Override protected void onDestroy(){
        if(portal!=null)portal.cancel();
        bridge.reset();
        if(chooser!=null){chooser.onReceiveValue(null);chooser=null;}
        if(dashboard!=null){dashboard.removeJavascriptInterface("BoothNative");dashboard.destroy();}
        super.onDestroy();
    }
    private static JSONObject json(Object... values) {
        JSONObject obj=new JSONObject();
        try{for(int i=0;i<values.length;i+=2)obj.put((String)values[i],values[i+1]);}catch(Exception ignored){}
        return obj;
    }
    private static String err(String message){return json("error",message).toString();}
    private static String binding(String mall,String user) throws Exception{
        byte[] bytes=MessageDigest.getInstance("SHA-256").digest((mall+"\0"+user).getBytes(StandardCharsets.UTF_8));
        StringBuilder out=new StringBuilder(); for(byte b:bytes)out.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
        return out.toString();
    }

    public final class NativeBridge {
        private boolean enabled=false;
        private String id, response;
        private int requestedOffset;
        @JavascriptInterface public synchronized String status(){
            return json("enabled",enabled,"canEnable",BuildConfig.DEVELOPMENT_CONNECTOR).toString();
        }
        @JavascriptInterface public synchronized String enable(){
            enabled=BuildConfig.DEVELOPMENT_CONNECTOR;return status();
        }
        @JavascriptInterface public synchronized String disable(){
            enabled=false;runOnUiThread(()->{if(portal!=null)portal.cancel();});return status();
        }
        @JavascriptInterface public synchronized String startSync(String input) {
            if(!enabled||!BuildConfig.DEVELOPMENT_CONNECTOR)return err("Live connection is disabled.");
            if(id!=null)return err("A sync is already running.");
            if(input==null||input.length()>4096)return err("Enter valid connection details.");
            try{
                JSONObject data=new JSONObject(input);
                final String mall=data.optString("mall"),user=data.optString("username").trim(),pass=data.optString("password");
                if(!mall.matches("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")||user.isEmpty()||user.length()>254||pass.isEmpty()||pass.length()>1024)return err("Enter valid mall and sign-in details.");
                final String key=binding(mall,user), requestId=UUID.randomUUID().toString();
                id=requestId;response=null;requestedOffset=0;
                runOnUiThread(()->{
                    synchronized(NativeBridge.this){if(!requestId.equals(id)||!enabled){finish(requestId,json("error","Live connection is disabled."));return;}}
                    try{
                        portal=new PortalConnector(MainActivity.this,root,mall,user,pass,(bundle,error)->{
                            portal=null;finish(requestId,error==null?json("bundle",bundle,"accountKey",key):json("error",error));
                        });
                        portal.start();
                    }catch(Exception ex){portal=null;finish(requestId,json("error","Could not start the Android portal connector."));}
                });
                return json("id",requestId).toString();
            }catch(Exception ex){return err("Enter valid connection details.");}
        }
        private synchronized void finish(String requestId,JSONObject value){
            if(requestId.equals(id)){response=value.toString();requestedOffset=0;}
        }
        @JavascriptInterface public synchronized String readResult(String requestId,int offset){
            if(requestId==null||!requestId.equals(id))return err("Sync result is unavailable.");
            if(response==null)return json("state","pending").toString();
            if(offset!=requestedOffset||offset<0||offset>response.length())return err("Invalid sync response offset.");
            int end=Math.min(response.length(),offset+32000);
            if(end<response.length()&&end>offset&&Character.isHighSurrogate(response.charAt(end-1)))end--;
            boolean done=end==response.length();
            String part=response.substring(offset,end);
            requestedOffset=end;
            if(done)resetRequest();
            return json("state","part","chunk",part,"next",end,"done",done).toString();
        }
        @JavascriptInterface public synchronized void cancel(String requestId){
            if(requestId!=null&&requestId.equals(id)){
                resetRequest();runOnUiThread(()->{if(portal!=null)portal.cancel();});
            }
        }
        private void resetRequest(){id=null;response=null;requestedOffset=0;}
        synchronized void reset(){enabled=false;resetRequest();}
    }
}
