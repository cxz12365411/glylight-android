package cn.glylight.lab;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.hardware.camera2.*;
import android.hardware.camera2.params.*;
import android.media.*;
import android.os.*;
import android.util.Size;
import android.view.*;
import android.widget.*;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.util.*;
import org.json.*;

/** Same-session AE/AWB controls, no network, media scan or external storage.
 * One in-flight request at a time, paired with the JPEG by sensor timestamp.
 * Only capture result fields are recorded as actual settings. */
public final class LabCamera extends Activity implements TextureView.SurfaceTextureListener {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private HandlerThread worker;
    private Handler io;
    private CameraDevice camera;
    private CameraCaptureSession stream;
    private volatile ImageReader reader;
    private CaptureRequest.Builder preview;
    private TextureView texture;
    private Surface surface;
    private Size size,jpeg;
    private String camId,sessionId;
    private boolean canAE,canWB,ae,wb,ready,active,opening,front;
    private int sensor,focusMode=-1,revision,generation;
    private long lastUpdate;
    private TextView info,status;
    private Button exposure,balance,shoot,finish;
    private final JSONArray shots=new JSONArray();
    private volatile Shot pending;
    private static final int MAX=8;
    private static final int MINT=0xff60efd0,PALE=0xffcfe3e2,DARK=0xff092c31,WHITE=0xffffffff;
    private static final class Shot {
        final String file=UUID.randomUUID().toString()+".jpg";
        final String session;
        final boolean wantAE,wantWB;
        final long at=System.currentTimeMillis();
        long timestamp;
        TotalCaptureResult values;
        boolean fileReady;
        Shot(String key, boolean a, boolean b){session=key;wantAE=a;wantWB=b;}
    }
    private int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    private TextView label(String text,int sp,int color){
        TextView t=new TextView(this);
        t.setText(text);t.setTextColor(color);t.setTextSize(sp);
        t.setPadding(dp(4),dp(3),dp(4),dp(3));return t;
    }
    private LinearLayout bar(LinearLayout parent){
        LinearLayout t=new LinearLayout(this);t.setGravity(Gravity.CENTER_VERTICAL);
        parent.addView(t,new LinearLayout.LayoutParams(-1,-2));return t;
    }
    private void paint(Button b,boolean chosen) {
        GradientDrawable d=new GradientDrawable();
        d.setColor(chosen?MINT:0xff1b464a);d.setCornerRadius(dp(14));
        b.setBackground(d);b.setTextColor(chosen?DARK:WHITE);
    }
    private Button add(LinearLayout row,String title,boolean on,View.OnClickListener action) {
        Button b=new Button(this);b.setText(title);b.setTextSize(14);b.setAllCaps(false);
        b.setMinWidth(0);b.setMinimumWidth(0);b.setPadding(dp(2),0,dp(2),0);
        paint(b,on);b.setOnClickListener(action);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,dp(49),1);p.setMargins(dp(3),dp(4),dp(3),dp(4));
        row.addView(b,p);return b;
    }
    private void enable(Button b,boolean yes){b.setAlpha(yes?1:.48f);b.setEnabled(yes);}
    private void controls(){
        boolean available=stream!=null&&preview!=null&&pending==null;
        enable(exposure,available&&canAE);enable(balance,available&&canWB);
        paint(exposure,ae);paint(balance,wb);
        exposure.setText(!canAE?"不支持曝光锁":ae?"解除曝光锁":"锁定曝光");
        balance.setText(!canWB?"不支持白平衡锁":wb?"解除白平衡锁":"锁定白平衡");
        enable(shoot,available&&ready&&shots.length()<MAX);
        shoot.setText(pending==null?shots.length()>=MAX?"本批已满":"拍摄":"保存中…");
        enable(finish,pending==null&&shots.length()>0);
        finish.setText("完成 · "+shots.length()+" 张");
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setNavigationBarColor(DARK);
        LinearLayout base=new LinearLayout(this);base.setOrientation(LinearLayout.VERTICAL);
        base.setBackgroundColor(DARK);base.setPadding(dp(12),dp(8),dp(12),dp(10));
        if(Build.VERSION.SDK_INT>=35)base.setOnApplyWindowInsetsListener((v,i)->{
            Insets b=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(b.left+dp(10),b.top+dp(4),b.right+dp(10),b.bottom+dp(4));
            return WindowInsets.CONSUMED;
        });
        LinearLayout header=bar(base);
        TextView title=label("实验相机",20,WHITE);title.setTypeface(Typeface.DEFAULT_BOLD);
        header.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        TextView back=label("  返回  ",15,MINT);back.setOnClickListener(v->onBackPressed());back.setMinHeight(dp(42));back.setGravity(Gravity.CENTER);
        header.addView(back);
        base.addView(label("固定机位和光源，等画面稳定再锁定。可连续拍摄 8 张，切到后台或重新开相机会解除锁定。",13,PALE));
        texture=new TextureView(this);texture.setSurfaceTextureListener(this);
        base.addView(texture,new LinearLayout.LayoutParams(-1,0,1));
        info=label("正在连接相机…",14,PALE);base.addView(info);
        status=label("自动模式",14,MINT);status.setMinLines(2);base.addView(status);
        LinearLayout locks=bar(base);
        exposure=add(locks,"曝光",false,v->{ae=!ae;changeLocks();});
        balance=add(locks,"白平衡",false,v->{wb=!wb;changeLocks();});
        LinearLayout actions=bar(base);
        shoot=add(actions,"拍摄",true,v->capture());
        finish=add(actions,"完成",false,v->send());
        controls();setContentView(base);
        worker=new HandlerThread("jpeg-storage");worker.start();io=new Handler(worker.getLooper());
        if(state!=null){
            try{
                JSONArray saved=new JSONArray(state.getString("shots","[]"));
                for(int i=0;i<saved.length();i++) shots.put(saved.getJSONObject(i));
            }catch(JSONException ignored){}
        }
    }
    @Override public void onSaveInstanceState(Bundle s){s.putString("shots",shots.toString());super.onSaveInstanceState(s);}
    private void send(){
        if(pending!=null||shots.length()==0)return;
        setResult(RESULT_OK,new Intent().putExtra("report",shots.toString()));finish();
    }
    @Override public void onBackPressed(){
        if(pending!=null){notice("正在保存，请稍后再返回");return;}
        if(shots.length()==0){finish();return;}
        new AlertDialog.Builder(this).setTitle("保留这批照片？")
         .setMessage("可回到取样页逐张处理。").setPositiveButton("带回取样页",(d,w)->send())
         .setNegativeButton("放弃这批",(d,w)->{setResult(RESULT_CANCELED);finish();})
         .setNeutralButton("继续拍摄",null).show();
    }
    private void notice(String t){Toast.makeText(this,t,Toast.LENGTH_LONG).show();}
    private void error(String t){
        closeSession();info.setText("相机不可用");status.setText(t+"。可返回后从相册导入。");
    }
    private void closeSession(){
        generation++;opening=false;pending=null;ready=false;ae=false;wb=false;preview=null;
        if(stream!=null){stream.close();stream=null;}
        if(camera!=null){camera.close();camera=null;}
        if(reader!=null){reader.close();reader=null;}
        if(surface!=null){surface.release();surface=null;}
        controls();
    }
    @Override protected void onResume(){super.onResume();active=true;connect();}
    @Override protected void onPause(){active=false;closeSession();super.onPause();}
    @Override protected void onDestroy(){if(worker!=null)worker.quitSafely();super.onDestroy();}
    @Override public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){connect();}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t){closeSession();return true;}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){transform();}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture t){}
    private static Size choose(Size[] sizes,long limit,double target){
        Size best=null;double penalty=Double.MAX_VALUE;
        for(Size s:sizes){
            long n=(long)s.getWidth()*s.getHeight();
            if(n>limit||Math.max(s.getWidth(),s.getHeight())>8192)continue;
            double f=Math.abs(s.getWidth()/(double)s.getHeight()-target)*4+1.0-n/(double)limit;
            if(f<penalty){penalty=f;best=s;}
        }
        return best;
    }
    private int rotation(){return getWindowManager().getDefaultDisplay().getRotation()*90;}
    private void transform(){
        if(size==null||!texture.isAvailable())return;
        int turn=(sensor+(front?rotation():-rotation())+360)%360;
        float w=texture.getWidth(),h=texture.getHeight();
        if(w==0||h==0)return;
        float a=turn%180==0?size.getWidth():size.getHeight(),b=turn%180==0?size.getHeight():size.getWidth();
        float fit=Math.min(w/a,h/b);
        Matrix m=new Matrix();
        m.setScale(a*fit/w,b*fit/h,w/2,h/2);
        if(rotation()!=0){
            int degrees=-rotation();
            if(rotation()%180!=0)m.setScale(b*fit/w,a*fit/h,w/2,h/2);
            m.postRotate(degrees,w/2,h/2);
        }
        texture.setTransform(m);
    }
    private void connect(){
        if(!active||!texture.isAvailable()||opening||camera!=null)return;
        opening=true;final int gen=++generation;
        try{
            CameraManager manager=getSystemService(CameraManager.class);
            String pick=null;
            for(String id:manager.getCameraIdList()){
                CameraCharacteristics c=manager.getCameraCharacteristics(id);
                if(c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)==null)continue;
                if(pick==null)pick=id;
                if(Objects.equals(c.get(CameraCharacteristics.LENS_FACING),CameraCharacteristics.LENS_FACING_BACK)){pick=id;break;}
            }
            if(pick==null){error("未发现可用相机");return;}
            camId=pick;
            CameraCharacteristics c=manager.getCameraCharacteristics(pick);
            StreamConfigurationMap map=c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            canAE=Boolean.TRUE.equals(c.get(CameraCharacteristics.CONTROL_AE_LOCK_AVAILABLE));
            canWB=Boolean.TRUE.equals(c.get(CameraCharacteristics.CONTROL_AWB_LOCK_AVAILABLE));
            front=Objects.equals(c.get(CameraCharacteristics.LENS_FACING),CameraCharacteristics.LENS_FACING_FRONT);
            sensor=c.get(CameraCharacteristics.SENSOR_ORIENTATION);
            focusMode=-1;
            int[] af=c.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
            if(af!=null)for(int n:af)if(n==CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)focusMode=n;
            jpeg=choose(map.getOutputSizes(ImageFormat.JPEG),12500000,4.0/3);
            if(jpeg==null)jpeg=choose(map.getOutputSizes(ImageFormat.JPEG),24000000,4.0/3);
            if(jpeg==null){error("没有可用的 JPEG 分辨率");return;}
            size=choose(map.getOutputSizes(SurfaceTexture.class),1920*1080,jpeg.getWidth()/(double)jpeg.getHeight());
            if(size==null){error("不支持预览分辨率");return;}
            transform();
            sessionId=UUID.randomUUID().toString();
            manager.openCamera(pick,new CameraDevice.StateCallback(){
                public void onOpened(CameraDevice d){
                    if(gen!=generation||!active){d.close();return;}
                    opening=false;camera=d;configure(gen);
                }
                public void onDisconnected(CameraDevice d){d.close();if(gen==generation)error("连接中断");}
                public void onError(CameraDevice d,int reason){d.close();if(gen==generation)error("相机连接失败 "+reason);}
            },ui);
        }catch(Exception ex){error("请检查相机权限或是否被占用");}
    }
    private void configure(int gen){
        try{
            SurfaceTexture t=texture.getSurfaceTexture();
            t.setDefaultBufferSize(size.getWidth(),size.getHeight());surface=new Surface(t);
            reader=ImageReader.newInstance(jpeg.getWidth(),jpeg.getHeight(),ImageFormat.JPEG,2);
            reader.setOnImageAvailableListener(this::storeJpeg,io);
            camera.createCaptureSession(Arrays.asList(surface,reader.getSurface()),new CameraCaptureSession.StateCallback(){
                @Override public void onConfigured(CameraCaptureSession s){
                    if(gen!=generation||camera==null){s.close();return;}
                    try{
                        stream=s;
                        preview=camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        preview.addTarget(surface);
                        changeLocks();
                    }catch(Exception ex){error("预览启动失败");}
                }
                @Override public void onConfigureFailed(CameraCaptureSession s){if(gen==generation)error("相机不支持此预览组合");}
            },ui);
        }catch(Exception ex){error("相机初始化失败");}
    }
    private static boolean lockOK(CaptureResult r, boolean exposure){
        Boolean flag=r.get(exposure?CaptureResult.CONTROL_AE_LOCK:CaptureResult.CONTROL_AWB_LOCK);
        Integer state=r.get(exposure?CaptureResult.CONTROL_AE_STATE:CaptureResult.CONTROL_AWB_STATE);
        int locked=exposure?CaptureResult.CONTROL_AE_STATE_LOCKED:CaptureResult.CONTROL_AWB_STATE_LOCKED;
        return !Boolean.FALSE.equals(flag) && (state==null?Boolean.TRUE.equals(flag):state==locked);
    }
    private void apply(CaptureRequest.Builder b, boolean exp, boolean white){
        b.set(CaptureRequest.CONTROL_MODE,CaptureRequest.CONTROL_MODE_AUTO);
        b.set(CaptureRequest.CONTROL_AE_MODE,CaptureRequest.CONTROL_AE_MODE_ON);
        b.set(CaptureRequest.CONTROL_AWB_MODE,CaptureRequest.CONTROL_AWB_MODE_AUTO);
        b.set(CaptureRequest.FLASH_MODE,CaptureRequest.FLASH_MODE_OFF);
        if(focusMode>=0)b.set(CaptureRequest.CONTROL_AF_MODE,focusMode);
        if(canAE)b.set(CaptureRequest.CONTROL_AE_LOCK,exp);
        if(canWB)b.set(CaptureRequest.CONTROL_AWB_LOCK,white);
    }
    private String indication(boolean can,boolean want,boolean ok){
        return !can?"不支持":!want?"自动":ok?"已锁":"等回报";
    }
    private void changeLocks(){
        if(stream==null||preview==null||pending!=null)return;
        final int id=++revision;
        sessionId=UUID.randomUUID().toString();
        ready=false;lastUpdate=0;controls();status.setText("等待设备确认…");
        try{
            apply(preview,ae,wb);preview.setTag(id);
            stream.setRepeatingRequest(preview.build(),new CameraCaptureSession.CaptureCallback(){
                @Override public void onCaptureCompleted(CameraCaptureSession s,CaptureRequest req,TotalCaptureResult result){
                    if(s!=stream||!Objects.equals(req.getTag(),revision)||pending!=null)return;
                    long now=SystemClock.elapsedRealtime();
                    if(now-lastUpdate<280)return;
                    lastUpdate=now;
                    Integer iso=result.get(CaptureResult.SENSOR_SENSITIVITY);
                    Long ns=result.get(CaptureResult.SENSOR_EXPOSURE_TIME);
                    boolean a=lockOK(result,true),w=lockOK(result,false);
                    boolean ok=(!ae||a)&&(!wb||w);
                    info.setText(jpeg.getWidth()+" × "+jpeg.getHeight()+"  ·  ISO "+(iso==null?"—":iso)
                      +"  ·  "+(ns==null?"—":String.format(Locale.ROOT,"%.2f ms",ns/1e6)));
                    status.setText("曝光"+indication(canAE,ae,a)+"  /  白平衡"+indication(canWB,wb,w)+"\n"+
                        (!ok?"未确认时暂停拍摄，可解除对应锁定":shots.length()>=MAX?"已满 8 张，请点完成":"完成后可逐张取样，保存后计入实验"));
                    if(ready!=ok){ready=ok;controls();}
                }
            },ui);
            ui.postDelayed(()->{
                if(id==revision&&stream!=null&&pending==null&&!ready&&lastUpdate==0)
                    error("预览超时");
            },10000);
        }catch(Exception ex){error("设备拒绝当前拍摄设置");}
    }
    private void capture(){
        if(!ready||stream==null||pending!=null||shots.length()>=MAX)return;
        final Shot shot=new Shot(sessionId,ae,wb);
        pending=shot;controls();
        try{
            CaptureRequest.Builder b=camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
            apply(b,ae,wb);b.addTarget(reader.getSurface());
            b.set(CaptureRequest.JPEG_ORIENTATION,(sensor+(front?rotation():-rotation())+360)%360);
            b.set(CaptureRequest.JPEG_QUALITY,(byte)96);
            stream.capture(b.build(),new CameraCaptureSession.CaptureCallback(){
                @Override public void onCaptureCompleted(CameraCaptureSession s,CaptureRequest req,TotalCaptureResult r){
                    if(pending==shot){shot.values=r;combine(shot);}
                }
                @Override public void onCaptureFailed(CameraCaptureSession s,CaptureRequest req,CaptureFailure f){
                    if(pending==shot)error("设备未能拍照");
                }
            },ui);
            ui.postDelayed(()->{if(pending==shot)error("照片或拍摄参数返回超时");},12500);
        }catch(Exception ex){error("拍摄请求失败");}
    }
    private void storeJpeg(ImageReader source){
        final Shot shot=pending;
        try(Image im=source.acquireNextImage()){
            if(shot==null||im==null||source!=reader)return;
            long ts=im.getTimestamp();
            ByteBuffer b=im.getPlanes()[0].getBuffer();
            if(b.remaining()<=0||b.remaining()>32*1024*1024)throw new java.io.IOException();
            File dir=new File(getCacheDir(),"capture");
            if(!dir.isDirectory()&&!dir.mkdirs())throw new java.io.IOException();
            File f=new File(dir,shot.file);
            if(!f.createNewFile())throw new java.io.IOException();
            try(FileOutputStream os=new FileOutputStream(f)){
                while(b.hasRemaining())os.getChannel().write(b);
            }
            ui.post(()->{if(pending==shot){shot.timestamp=ts;shot.fileReady=true;combine(shot);}});
        }catch(Exception ex){ui.post(()->{if(shot!=null&&pending==shot)error("未保存照片，请检查存储空间");});}
    }
    private void combine(Shot s){
        if(pending!=s||s.values==null||!s.fileReady)return;
        TotalCaptureResult r=s.values;
        Long ts=r.get(CaptureResult.SENSOR_TIMESTAMP);
        if(ts!=null&&ts>0&&s.timestamp>0&&ts!=s.timestamp){error("照片时间戳与拍摄记录不一致");return;}
        try{
            boolean lA=canAE&&lockOK(r,true),lW=canWB&&lockOK(r,false);
            int index=1;
            for(int i=0;i<shots.length();i++)if(s.session.equals(shots.getJSONObject(i).optString("session")))index++;
            JSONObject o=new JSONObject();
            o.put("file",s.file).put("at",s.at)
             .put("session",s.session).put("sequence",index).put("cameraId",camId)
             .put("model",Build.MANUFACTURER+" "+Build.MODEL).put("aeSupported",canAE).put("awbSupported",canWB)
             .put("aeRequested",s.wantAE).put("awbRequested",s.wantWB).put("aeLocked",lA).put("awbLocked",lW)
             .put("iso",r.get(CaptureResult.SENSOR_SENSITIVITY)).put("exposureNs",r.get(CaptureResult.SENSOR_EXPOSURE_TIME))
             .put("aperture",r.get(CaptureResult.LENS_APERTURE)).put("focusD",r.get(CaptureResult.LENS_FOCUS_DISTANCE))
             .put("aeState",r.get(CaptureResult.CONTROL_AE_STATE)).put("awbState",r.get(CaptureResult.CONTROL_AWB_STATE))
             .put("timestampMatched",ts!=null&&ts>0&&s.timestamp>0);
            RggbChannelVector gains=r.get(CaptureResult.COLOR_CORRECTION_GAINS);
            if(gains!=null)o.put("gains",new JSONArray().put(gains.getRed()).put(gains.getGreenEven())
              .put(gains.getGreenOdd()).put(gains.getBlue()));
            shots.put(o);
            pending=null;controls();
            if((s.wantAE&&!lA)||(s.wantWB&&!lW))
                notice("照片已保存，但成片未确认所选锁定，请复核拍摄条件");
            else Toast.makeText(this,"已拍 "+shots.length()+" 张",Toast.LENGTH_SHORT).show();
        }catch(Exception ex){error("拍摄参数异常");}
    }
}
