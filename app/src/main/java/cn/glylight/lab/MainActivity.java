package cn.glylight.lab;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.UUID;

public final class MainActivity extends Activity {
    private static final int IMPORT=131,CAPTURE=132,SAVE=133,LAB=134,ASK_CAMERA=135;
    private boolean pendingLab;
    private volatile String report="[]";
    private static final String BASE="https://app.glylight.invalid/";
    private WebView page;
    private Uri capture, recovery;
    private ValueCallback<Uri[]> fileCallback;
    private final ExportBridge bridge=new ExportBridge();
    private long backTime;
    private void say(String s){ Toast.makeText(this,s,Toast.LENGTH_LONG).show(); }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().setStatusBarColor(0xff092c31);
        getWindow().setNavigationBarColor(Color.WHITE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        FrameLayout root=new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        page=new WebView(this);
        // On virtual GPUs the WebView tile cache can display stale regions.
        if ("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE)) {
            page.setLayerType(View.LAYER_TYPE_SOFTWARE,null);
        }
        page.setBackgroundColor(0xfff3f7f6);
        root.addView(page,new FrameLayout.LayoutParams(-1,-1));
        View top=new View(this); top.setBackgroundColor(0xff092c31);
        root.addView(top,new FrameLayout.LayoutParams(-1,0));
        if(Build.VERSION.SDK_INT>=35){
            root.setOnApplyWindowInsetsListener((v,i)->{
                android.graphics.Insets bars=i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                FrameLayout.LayoutParams lp=(FrameLayout.LayoutParams)page.getLayoutParams();
                lp.setMargins(bars.left,bars.top,bars.right,bars.bottom);
                page.setLayoutParams(lp);
                top.getLayoutParams().height=bars.top;top.requestLayout();
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        WebSettings w=page.getSettings();
        w.setJavaScriptEnabled(true); w.setDomStorageEnabled(true);
        w.setAllowFileAccess(false);w.setAllowContentAccess(true);
        w.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        w.setJavaScriptCanOpenWindowsAutomatically(false);w.setTextZoom(100);
        w.setCacheMode(WebSettings.LOAD_NO_CACHE);
        page.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r){
                String url=r.getUrl().toString();
                if(url.startsWith(BASE)){
                    String s=url.substring(BASE.length());
                    if(s.matches("[a-zA-Z0-9_-]+[.](html|css|js|svg|png)")){
                        String mime=s.endsWith(".js")?"application/javascript":s.endsWith(".css")?"text/css":s.endsWith(".svg")?"image/svg+xml":s.endsWith(".png")?"image/png":"text/html";
                        try {return new WebResourceResponse(mime,"UTF-8",getAssets().open(s));}
                        catch(IOException ignored){}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        page.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(fileCallback!=null)fileCallback.onReceiveValue(null);
                fileCallback=cb;
                try{
                    if(params.getMode()==WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE){
                        labOrRecover();
                    }else if(params.isCaptureEnabled()){
                        if(recovery!=null && PhotoProvider.file(MainActivity.this,recovery).length()>0){
                            Uri last=recovery;
                            new android.app.AlertDialog.Builder(MainActivity.this)
                              .setTitle("恢复上次拍照")
                              .setMessage("相机返回时应用被系统重启。是否使用刚拍的原图？请核对样品类型。")
                              .setPositiveButton("使用原图",(dialog,which)->{
                                  recovery=null;fileCallback=null;cb.onReceiveValue(new Uri[]{last});
                              })
                              .setNegativeButton("放弃",(dialog,which)->{
                                  recovery=null;fileCallback=null;cb.onReceiveValue(null);
                              })
                              .setOnCancelListener(dialog->{fileCallback=null;cb.onReceiveValue(null);}).show();
                            return true;
                        }
                        startCamera(false);
                    }else{
                        Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                        pick.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/webp"});
                        startActivityForResult(pick,IMPORT);
                    }
                }catch(Exception e){
                    say("无法打开相机或文件选择器，请检查系统应用后重试。");
                    fileCallback.onReceiveValue(null);fileCallback=null;
                }
                return true;
            }
        });
        page.addJavascriptInterface(bridge,"GlyHost");
        File[] old=new File(getCacheDir(),"capture").listFiles();
        if(old!=null) for(File f:old) if(f.lastModified()<System.currentTimeMillis()-86400000L) f.delete();
        if(state!=null){
            capture=state.getParcelable("capture");recovery=state.getParcelable("recovery");
        }
        if(state!=null && state.getString("pending")!=null){
            String name=state.getString("pending");
            if(name.matches("report-[0-9]+[.]tmp")){
                File f=new File(getCacheDir(),name); if(f.isFile()){bridge.pending=f;bridge.picking=true;}
            }
        }
        File[] orphaned=getCacheDir().listFiles((dir,name)->name.startsWith("report-") && name.endsWith(".tmp"));
        if(orphaned!=null) for(File f:orphaned) if(!f.equals(bridge.pending)&&f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
        page.loadUrl(BASE+"index.html");
    }
    private void resolvePhotos(Uri[] out){
        ValueCallback<Uri[]> cb=fileCallback;
        fileCallback=null;
        if(cb!=null)cb.onReceiveValue(out);
    }
    // Save the short-lived receipt across an activity restart. JPEG bytes stay in private
    // cache until the WebView has committed independent Blob copies to the current project.
    private SharedPreferences staging(){return getSharedPreferences("lab-transfer",MODE_PRIVATE);}
    private Uri[] labPhotos(String receipt) throws Exception{
        org.json.JSONArray list=new org.json.JSONArray(receipt);
        if(list.length()<1||list.length()>8)throw new IOException();
        Uri[] photos=new Uri[list.length()];
        for(int i=0;i<photos.length;i++){
            String name=list.getJSONObject(i).getString("file");
            photos[i]=Uri.parse("content://"+PhotoProvider.AUTH+"/"+name);
            File f=PhotoProvider.file(this,photos[i]);
            if(!f.isFile()||f.length()==0||f.length()>32L*1024*1024)throw new IOException();
        }
        return photos;
    }
    private void labOrRecover(){
        String saved=staging().getString("batch",null);
        if(saved==null){startCamera(true);return;}
        try{
            Uri[] photos=labPhotos(saved);
            new android.app.AlertDialog.Builder(this)
              .setTitle("恢复上次拍摄的 "+photos.length+" 张照片？")
              .setMessage("上次导入未确认完成。恢复会加入当前项目，采用此次选择的用途。请先核对项目和待处理列表。")
              .setPositiveButton("转入当前项目",(dialog,which)->{report=saved;resolvePhotos(photos);})
              .setNeutralButton("稍后",(dialog,which)->resolvePhotos(null))
              .setNegativeButton("放弃并重拍",(dialog,which)->{
                  staging().edit().remove("batch").apply();
                  for(Uri u:photos)PhotoProvider.file(this,u).delete();
                  startCamera(true);
              })
              .setOnCancelListener(dialog->resolvePhotos(null)).show();
        }catch(Exception e){
            staging().edit().remove("batch").apply();
            say("上次未导入的缓存已失效，请重新拍摄");startCamera(true);
        }
    }
    private void startCamera(boolean lab){
        pendingLab=lab;
        if(checkSelfPermission(android.Manifest.permission.CAMERA)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{android.Manifest.permission.CAMERA},ASK_CAMERA);
            return;
        }
        try{
            if(lab){
                report="[]";
                startActivityForResult(new Intent(this,LabCamera.class),LAB);
                return;
            }
            capture=Uri.parse("content://"+PhotoProvider.AUTH+"/"+UUID.randomUUID()+".jpg");
            File f=PhotoProvider.file(this,capture);
            f.getParentFile().mkdirs(); if(!f.createNewFile())throw new IOException();
            Intent camera=new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            camera.putExtra(MediaStore.EXTRA_OUTPUT,capture);
            camera.setClipData(ClipData.newRawUri("Photo",capture));
            camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(camera,CAPTURE);
        }catch(Exception e){resolvePhotos(null);say("相机暂时不可用，可从相册导入原图。");}
    }
    @Override public void onRequestPermissionsResult(int req,String[] perms,int[] grants){
        super.onRequestPermissionsResult(req,perms,grants);
        if(req!=ASK_CAMERA)return;
        if(fileCallback!=null&&grants.length>0&&grants[0]==android.content.pm.PackageManager.PERMISSION_GRANTED){
            startCamera(pendingLab);
        }else{resolvePhotos(null);say("未获得相机权限。可以从相册导入，或在系统设置的应用权限中允许相机。");}
    }
    @Override protected void onSaveInstanceState(Bundle out){
        out.putParcelable("capture",capture);
        out.putParcelable("recovery",recovery);
        if(bridge.picking && bridge.pending!=null)out.putString("pending",bridge.pending.getName());
        super.onSaveInstanceState(out);
    }
    @Override protected void onActivityResult(int req,int code,Intent data){
        super.onActivityResult(req,code,data);
        Uri result=(code==RESULT_OK && data!=null)?data.getData():null;
        if(req==LAB){
            if(code!=RESULT_OK||data==null){resolvePhotos(null);return;}
            try{
                String receipt=data.getStringExtra("report");
                Uri[] photos=labPhotos(receipt);
                report=receipt;
                staging().edit().putString("batch",receipt).apply();
                if(fileCallback==null){say("页面已重启，请在原项目点实验相机恢复照片。");return;}
                resolvePhotos(photos);
            }catch(Exception ex){resolvePhotos(null);say("无法读取本次拍摄的完整数据，请重试。");}
        }else if(req==SAVE){
            bridge.picking=false;final File temp=bridge.pending; final Uri destination=result;
            if(temp==null){say("临时文件已失效，请重新导出。");return;}
            if(result==null){temp.delete();bridge.pending=null;say("已取消导出");return;}
            new Thread(()->{
                boolean ok=false;
                try(InputStream in=new FileInputStream(temp); OutputStream out=getContentResolver().openOutputStream(destination,"wt")){
                    if(out==null)throw new IOException();
                    byte[] dataBuf=new byte[65536]; int n;
                    while((n=in.read(dataBuf))!=-1)out.write(dataBuf,0,n);
                    out.flush();ok=true;
                }catch(Exception e){ok=false;}
                temp.delete();bridge.pending=null;
                final boolean done=ok;
                runOnUiThread(()->say(done?"已保存到所选位置":"保存失败，请换一个目录重试"));
            },"save-workbook").start();
        }else if(req==CAPTURE||req==IMPORT){
            if(req==CAPTURE && capture!=null){
                revokeUriPermission(capture,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                if(code==RESULT_OK && PhotoProvider.file(this,capture).length()>0)result=capture;
            }
            if(result!=null&&!"content".equals(result.getScheme()))result=null;
            if(fileCallback!=null)fileCallback.onReceiveValue(result==null?null:new Uri[]{result});
            else if(req==CAPTURE && capture!=null && capture.equals(result)){
                recovery=capture;
                say("拍摄的照片已保留，请回到原来页面再点拍照以恢复。");
            } else if(code==RESULT_OK)say("系统重新启动了页面，请重新选择图片。");
            if(req==CAPTURE)capture=null;
            fileCallback=null;
        }
    }
    public final class ExportBridge {
        private volatile File pending;
        private volatile boolean picking;
        private FileOutputStream out;
        private String title;
        @JavascriptInterface public String cameraReport(){return report;}
        @JavascriptInterface public void photosStored(String name){
            String saved=staging().getString("batch",null);
            if(saved==null||!saved.equals(report))return;
            try{
                Uri[] uris=labPhotos(saved);
                if(!uris[0].getLastPathSegment().equals(name))return;
                staging().edit().remove("batch").apply();
                for(Uri u:uris)PhotoProvider.file(MainActivity.this,u).delete();
                report="[]";
            }catch(Exception ignored){}
        }
        @JavascriptInterface public String device(){return Build.MANUFACTURER+" "+Build.MODEL;}
        @JavascriptInterface public synchronized boolean begin(String name){
            if(pending!=null||!name.matches("GlyLight-[0-9_-]+[.](xlsx|zip)"))return false;
            try{title=name;pending=File.createTempFile("report-",".tmp",getCacheDir());out=new FileOutputStream(pending);return true;}
            catch(Exception e){cancel();return false;}
        }
        @JavascriptInterface public synchronized boolean chunk(String data){
            if(out==null||data.length()>512*1024)return false;
            try{out.write(Base64.decode(data,Base64.NO_WRAP));return true;}
            catch(Exception e){cancel();return false;}
        }
        @JavascriptInterface public synchronized void cancel(){
            if(out!=null)try{out.close();}catch(Exception ignored){}
            out=null;if(pending!=null)pending.delete();pending=null;
        }
        @JavascriptInterface public synchronized boolean finish(){
            if(out==null)return false;
            try{out.close();out=null;}catch(Exception e){cancel();return false;}
            runOnUiThread(()->{
                Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(title.endsWith(".zip")?"application/zip":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
                intent.putExtra(Intent.EXTRA_TITLE,title);
                try{picking=true;startActivityForResult(intent,SAVE);}catch(Exception e){picking=false;cancel();say("系统文件管理器不可用");}
            });return true;
        }
    }
    @Override public void onBackPressed(){
        page.evaluateJavascript("window.onLabBack && window.onLabBack()",s->{
            if(!"true".equals(s)){
                long now=SystemClock.elapsedRealtime();
                if(now-backTime<2000)finish();
                else{backTime=now;say("再次返回退出荧标");}
            }
        });
    }
    @Override protected void onDestroy(){ if(page!=null){page.removeJavascriptInterface("GlyHost");page.destroy();} super.onDestroy(); }
}
