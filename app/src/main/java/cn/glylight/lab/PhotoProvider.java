package cn.glylight.lab;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** One transient, random capture token. No arbitrary files or directory access. */
public final class PhotoProvider extends ContentProvider {
    static final String AUTH = "cn.glylight.lab.photo";
    public boolean onCreate() {return true;}
    static File file(Context c, Uri u) {
        if (!AUTH.equals(u.getAuthority()) || u.getPathSegments().size()!=1 ||
            !u.getLastPathSegment().matches("[a-f0-9-]{36}[.]jpg")) throw new SecurityException();
        return new File(new File(c.getCacheDir(),"capture"),u.getLastPathSegment());
    }
    @Override public ParcelFileDescriptor openFile(Uri u,String mode) throws FileNotFoundException {
        File f=file(getContext(),u);
        if(!f.isFile())throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.parseMode(mode));
    }
    public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order) {
        File f=file(getContext(),uri);
        if (projection==null) projection=new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor out=new MatrixCursor(projection);
        Object[] row=new Object[projection.length];
        for(int i=0;i<row.length;i++){
            if(OpenableColumns.DISPLAY_NAME.equals(projection[i]))row[i]=f.getName();
            if(OpenableColumns.SIZE.equals(projection[i]))row[i]=f.length();
        }
        out.addRow(row); return out;
    }
    public String getType(Uri u){file(getContext(),u);return "image/jpeg";}
    public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
}
