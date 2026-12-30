package com.boothledger.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Local, one-shot read-only vendor export workflow. The portal never receives a native bridge. */
final class PortalConnector {
    interface Result { void complete(JSONObject bundle, String error); }
    interface Eval { void complete(JSONObject value); }
    private static final int MAX = 20 * 1024 * 1024;
    private static final long PAGE_WAIT = 25000, EXPORT_WAIT = 45000;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Context context;
    private final FrameLayout root;
    private final Result result;
    private final String origin;
    private final String script, readyScript;
    private final PortalNavigation navigation;
    private String loadingStatus="waiting for the first page to load";
    private String user, password;
    private WebView web;
    private boolean finished, evaluating, downloadInProgress;
    private int stage;
    private long deadline;
    private String inventory, pending, history;
    private StringBuilder chunks;
    private int offset;
    private String downloadFailure;
    private volatile HttpURLConnection connection;

    PortalConnector(Context context, FrameLayout root, String mall, String user, String password, Result result) throws Exception {
        this.context=context; this.root=root; this.user=user; this.password=password; this.result=result;
        this.origin="https://"+mall+".ricoconsign.com";
        navigation=new PortalNavigation(origin);
        script=asset("portal.js");readyScript=asset("portal-ready.js");
    }
    private String asset(String name) throws Exception {
        try(InputStream stream=context.getAssets().open(name)) {
            ByteArrayOutputStream out=new ByteArrayOutputStream(); byte[] b=new byte[4096]; int n;
            while((n=stream.read(b))!=-1)out.write(b,0,n);
            return new String(out.toByteArray(),StandardCharsets.UTF_8);
        }
    }
    boolean allowed(String address) { return PortalAddress.allowed(origin,address); }
    private String phase() {
        if(stage==0)return "opening or submitting sign-in";
        if(stage==1)return "waiting for vendor Inventory after sign-in";
        if(stage<=4)return "exporting Inventory";
        if(stage<=7)return "exporting pending payouts";
        return "exporting payout history";
    }
    private String redirectMessage(String address,String source) {
        return "Portal navigation stopped while "+phase()+". Expected "+PortalAddress.display(origin)
            +"; destination "+PortalAddress.display(address)+" ("+source+"). No cross-site navigation permitted.";
    }
    private void stopRedirect(String address,String source) { fail(redirectMessage(address,source)); }
    private static JSONObject obj(String key, Object value) {
        JSONObject o=new JSONObject(); try{o.put(key,value);}catch(Exception ignored){} return o;
    }
    private static String q(String value) { return JSONObject.quote(value==null?"":value); }
    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",java.util.Collections.emptyMap(),
            new ByteArrayInputStream(new byte[0]));
    }
    @SuppressLint("SetJavaScriptEnabled")
    void start() {
        CookieManager.getInstance().removeAllCookies(ignored -> {
            if(finished)return;
            CookieManager.getInstance().flush();
            android.webkit.WebStorage.getInstance().deleteOrigin(origin);
            web=new WebView(context);
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            web.setFocusable(false);
            web.setFocusableInTouchMode(false);
            web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.getSettings().setSaveFormData(false);
            web.getSettings().setSupportMultipleWindows(false);
            web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    if(PortalAddress.blankPage(r.getUrl().toString()))return false;
                    if(!allowed(r.getUrl().toString())) {
                        if(r.isForMainFrame())main.post(()->stopRedirect(r.getUrl().toString(),"navigation request"));
                        return true;
                    }
                    return false;
                }
                @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                    String address=r.getUrl().toString();
                    if(PortalAddress.blankPage(address)||allowed(address))return null;
                    if(r.isForMainFrame())main.post(()->stopRedirect(address,"network request"));
                    return blocked();
                }
                @Override public void onPageStarted(WebView v,String address,Bitmap favicon) {
                    if(finished)return;
                    navigation.started();loadingStatus="waiting for page to finish loading";
                    if(!PortalAddress.blankPage(address)&&!allowed(address)){
                        v.stopLoading();stopRedirect(address,"page started");
                    }
                }
                @Override public void onPageCommitVisible(WebView v,String address) {
                    if(!finished)markCommitted(address,"page committed");
                }
                @Override public void onPageFinished(WebView v,String address) {
                    if(!finished)markCommitted(address,"page finished");
                }
                @Override public void onReceivedError(WebView v,WebResourceRequest request,WebResourceError error) {
                    if(!finished&&request.isForMainFrame()&&!PortalAddress.blankPage(request.getUrl().toString()))
                        fail("Ricochet page failed to load while "+phase()+" (Android error "+error.getErrorCode()+").");
                }
                @Override public void onReceivedHttpError(WebView v,WebResourceRequest request,WebResourceResponse response) {
                    if(!finished&&request.isForMainFrame())
                        fail("Ricochet page returned HTTP "+response.getStatusCode()+" while "+phase()+".");
                }
                @Override public void onReceivedSslError(WebView v, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
                    handler.cancel();fail("The selected portal could not establish a secure connection.");
                }
            });
            web.setDownloadListener((url,agent,disposition,mime,length)->onDownload(url,agent,disposition,mime,length));
            // The remote WebView is placed behind the trusted dashboard, never above it.
            root.addView(web,0,new FrameLayout.LayoutParams(-1,-1));
            stage=0; deadline=SystemClock.elapsedRealtime()+PAGE_WAIT;
            main.postDelayed(()->fail("Ricochet sync timed out."),220000);
            web.loadUrl(origin+"/login");
            schedule();
        });
    }
    private void markCommitted(String address,String source) {
        if(PortalAddress.blankPage(address))return;
        if(!allowed(address)){stopRedirect(address,source);return;}
        navigation.committed(address);loadingStatus="waiting for portal controls";
    }
    private void schedule() { if(!finished) main.postDelayed(this::tick,220); }
    private void next() { stage++;deadline=SystemClock.elapsedRealtime()+((stage==4||stage==7||stage==10)?EXPORT_WAIT:PAGE_WAIT); schedule(); }
    private void eval(String action, Eval callback) {
        if(finished||web==null)return;
        String page=web.getUrl();
        PortalNavigation.Decision decision=navigation.evaluate(page);
        if(decision==PortalNavigation.Decision.WAIT) {loadingStatus="waiting for a committed portal page";callback.complete(obj("state","wait"));return;}
        if(decision==PortalNavigation.Decision.BLOCK){stopRedirect(page,"WebView current URL");return;}
        String code="(function(){const gate=("+readyScript+")("+q(origin)+");if(gate.state!=='ready')return JSON.stringify(gate);"
            +"if(!window.__boothPortal){"+script+"}return JSON.stringify("+action+");})()";
        evaluating=true;
        web.evaluateJavascript(code,raw->{
            evaluating=false;if(finished)return;
            JSONObject value;
            try {
                Object outer=new JSONTokener(raw==null?"null":raw).nextValue();
                value=outer instanceof String?new JSONObject((String)outer):obj("state","wait");
            }catch(Exception ex){value=obj("state","wait");}
            if("wrongOrigin".equals(value.optString("state"))){stopRedirect(value.optString("origin"),"document origin");return;}
            if("wait".equals(value.optString("state"))) {
                String reason=value.optString("reason");
                loadingStatus="document-origin-unavailable".equals(reason)?"waiting for the secure document origin":
                    "document-loading".equals(reason)?"waiting for document loading":"waiting for portal controls";
            } else loadingStatus="portal controls available";
            callback.complete(value);
        });
    }
    private void click(String name) {
        eval("window.__boothPortal.click("+q(name)+")",value->{
            if("ok".equals(value.optString("state")))next();else schedule();
        });
    }
    private void startExport() {
        final int startingStage=stage;
        chunks=null;offset=0;downloadFailure=null;downloadInProgress=false;
        eval("window.__boothPortal.arm()",armed->{
            if(stage!=startingStage)return;
            if(!"ok".equals(armed.optString("state"))){schedule();return;}
            eval("window.__boothPortal.click('Export')",clicked->{
                if(stage!=startingStage)return;
                if("ok".equals(clicked.optString("state")) || downloadInProgress)next();
                else schedule();
            });
        });
    }
    private void tick() {
        if(finished)return;
        if(evaluating){schedule();return;}
        if(SystemClock.elapsedRealtime()>deadline) {
            fail(stage<=1?"Could not complete sign-in ("+loadingStatus+"). Check the login or verification step.":"Could not locate or download a full CSV export in the portal ("+loadingStatus+").");return;
        }
        switch(stage) {
            case 0:
                eval("window.__boothPortal.login("+q(user)+","+q(password)+")",value->{
                    String state=value.optString("state");
                    if("unsafeForm".equals(state)){fail("Sign-in stopped because the form destination is not the selected mall: "+PortalAddress.display(value.optString("origin"))+".");}
                    else if("ok".equals(state)||"already".equals(state)){user="";password="";next();}
                    else schedule();
                });break;
            case 1: click("Inventory");break;
            case 2: click("More");break;
            case 3:case 6:case 9: startExport();break;
            case 4:case 7:case 10: waitExport();break;
            case 5: click("Payout");break;
            case 8: click("Payout History");break;
            default: done();
        }
    }
    private int exportGroup(){return (stage-3)/3;}
    private String exportName(){return exportGroup()==0?"Inventory":exportGroup()==1?"Pending payouts":"Payout history";}
    private boolean exportStage() { return stage==3||stage==4||stage==6||stage==7||stage==9||stage==10; }
    private void onDownload(String url,String agent,String disposition,String mime,long length) {
        if(finished || !exportStage() || downloadInProgress)return;
        if(length>MAX){downloadFailure="An export exceeded the 20 MB limit.";return;}
        if(url!=null && url.startsWith("blob:")) {
            String underlying=url.substring(5);
            if(!allowed(underlying)){downloadFailure="The export came from outside the selected mall.";return;}
            // Blob data stays in the portal document; read it in bounded chunks.
            final int group=exportGroup();
            if(evaluating)main.postDelayed(()->{if(!finished&&exportStage()&&exportGroup()==group)onDownload(url,agent,disposition,mime,length);},150);
            else eval("window.__boothPortal.blob("+q(url)+")",v->{});
            return;
        }
        if(!allowed(url)){downloadFailure="The export came from outside the selected mall.";return;}
        downloadInProgress=true;
        String referer=web.getUrl();
        final int exportGroup=(stage-3)/3;
        io.submit(()->{
            String value=null,error=null;
            try{value=fetch(url,agent,referer,disposition,mime);}catch(Exception ex){error="A CSV download failed or was invalid.";}
            final String data=value,problem=error;
            main.post(()->{
                if(finished||!exportStage()||(stage-3)/3!=exportGroup)return;
                downloadInProgress=false;
                if(problem!=null)downloadFailure=problem;
                else accept(data);
            });
        });
    }
    private String fetch(String address,String agent,String referer,String announcedName,String announcedMime) throws Exception {
        for(int hop=0;hop<4;hop++) {
            if(!allowed(address))throw new Exception();
            HttpURLConnection c=(HttpURLConnection)new URL(address).openConnection();
            connection=c;
            try{
                c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(15000);
                c.setRequestMethod("GET");c.setRequestProperty("Accept","text/csv,application/octet-stream;q=0.9");
                if(agent!=null)c.setRequestProperty("User-Agent",agent);
                if(allowed(referer))c.setRequestProperty("Referer",referer);
                String cookie=CookieManager.getInstance().getCookie(address);
                if(cookie!=null)c.setRequestProperty("Cookie",cookie);
                int status=c.getResponseCode();
                if(status>=300&&status<400){
                    String location=c.getHeaderField("Location"); if(location==null)throw new Exception();
                    address=URI.create(address).resolve(location).toString();continue;
                }
                if(status<200||status>=300)throw new Exception();
                // The selected portal's advertised MIME/filename may be generic. Read
                // bounded text and validate expected CSV headers in accept().
                String type=c.getContentType();
                String kind=(type==null?"":type).toLowerCase(java.util.Locale.ROOT);
                if(kind.contains("text/html")||kind.contains("application/json"))throw new Exception();
                if(c.getContentLengthLong()>MAX)throw new Exception();
                try(InputStream stream=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                    byte[] buffer=new byte[8192];int n,total=0;
                    while((n=stream.read(buffer))!=-1){total+=n;if(total>MAX)throw new Exception();out.write(buffer,0,n);}
                    return PortalCsv.decode(out.toByteArray());
                }
            } finally{c.disconnect();connection=null;}
        }
        throw new Exception();
    }
    private void waitExport() {
        if(downloadFailure!=null){fail(downloadFailure);return;}
        if(downloadInProgress){schedule();return;}
        final int waitingStage=stage;
        eval("window.__boothPortal.read("+offset+")",value->{
            if(stage!=waitingStage)return;
            if("error".equals(value.optString("state"))){
                String reason=value.optString("reason"),detail;
                switch(reason){
                    case "empty":detail="the file was empty";break;
                    case "large":detail="the file exceeded 20 MB";break;
                    case "encoding":detail="the file was not supported text";break;
                    case "unavailable":detail="the temporary download could not be read";break;
                    default:detail="the generated file could not be read";
                }
                fail(exportName()+" export failed: "+detail+".");return;
            }
            if(!"part".equals(value.optString("state"))){schedule();return;}
            if(chunks==null)chunks=new StringBuilder();
            String piece=value.optString("chunk","");
            int nextOffset=value.optInt("next",-1);
            if(nextOffset!=offset+piece.length() || nextOffset>MAX || (nextOffset==offset&&!value.optBoolean("done"))){fail("The portal returned an invalid export.");return;}
            chunks.append(piece);offset=nextOffset;
            if(value.optBoolean("done")){accept(chunks.toString());}else schedule();
        });
    }
    private void accept(String csv) {
        if(finished||!exportStage())return;
        if(csv==null||csv.isEmpty()||csv.getBytes(StandardCharsets.UTF_8).length>MAX){fail("An export was empty or exceeded 20 MB.");return;}
        int group=exportGroup();
        if(!PortalCsv.headerMatches(csv,group)){fail(exportName()+" export did not contain the expected Ricochet CSV columns.");return;}
        if(group==0)inventory=csv;else if(group==1)pending=csv;else if(group==2)history=csv;else {fail("Unexpected export.");return;}
        chunks=null;stage=(group+1)*3+2;deadline=SystemClock.elapsedRealtime()+PAGE_WAIT;
        schedule();
    }
    private void done() {
        if(inventory==null||pending==null||history==null){fail("The export bundle was incomplete.");return;}
        try{
            JSONObject bundle=new JSONObject();
            bundle.put("source","ricochet");bundle.put("asOf",LocalDate.now(ZoneId.of("America/Los_Angeles")).toString());
            bundle.put("inventory",inventory);bundle.put("pending",pending);bundle.put("history",history);
            cleanup(); result.complete(bundle,null);
        }catch(Exception ex){fail("The export bundle was incomplete.");}
    }
    void cancel(){if(!finished)fail("Sync canceled.");}
    private void fail(String message){if(finished)return;cleanup();result.complete(null,message);}
    private void cleanup() {
        finished=true;user="";password="";inventory=null;pending=null;history=null;chunks=null;
        main.removeCallbacksAndMessages(null);
        HttpURLConnection c=connection;if(c!=null)c.disconnect();
        io.shutdownNow();
        if(web!=null){web.stopLoading();web.clearHistory();web.clearCache(true);root.removeView(web);web.destroy();web=null;}
        android.webkit.WebStorage.getInstance().deleteOrigin(origin);
        CookieManager.getInstance().removeAllCookies(v->CookieManager.getInstance().flush());
    }
}
