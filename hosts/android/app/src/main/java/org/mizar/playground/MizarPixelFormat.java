package org.mizar.playground;

/** Integer EXIF/straight-RGBA rules shared by the real Bitmap worker and tests.
 * This transforms actual decoded samples; it is not an image-decoder model.
 */
final class MizarPixelFormat {
    static final int MAX_BYTES=2097152, MAX_ENCODED=4194304, MAX_PIXELS=524288, MAX_EDGE=4096;
    static final class Failure extends Exception { final String code; Failure(String code){super("Invalid bounded pixel geometry or image container.");this.code=code;} }
    static void dimensions(int width,int height)throws Failure{if(width<1||height<1)throw new Failure("MEDIA_ERROR");if(width>MAX_EDGE||height>MAX_EDGE||(long)width*height>MAX_PIXELS)throw new Failure("RESOURCE_EXHAUSTED");}
    static int orientedWidth(int width,int height,int orientation)throws Failure{dimensions(width,height);if(orientation<1||orientation>8)throw new Failure("MEDIA_ERROR");return orientation>=5?height:width;}
    static int orientedHeight(int width,int height,int orientation)throws Failure{orientedWidth(width,height,orientation);return orientation>=5?width:height;}
    static int index(int x,int y,int width,int height,int orientation)throws Failure{
        int ow=orientedWidth(width,height,orientation),oh=orientedHeight(width,height,orientation);if(x<0||y<0||x>=ow||y>=oh)throw new Failure("INVALID_ARGUMENT");int rawX=x,rawY=y;
        switch(orientation){case 2:rawX=width-1-x;break;case 3:rawX=width-1-x;rawY=height-1-y;break;case 4:rawY=height-1-y;break;case 5:rawX=y;rawY=x;break;case 6:rawX=y;rawY=height-1-x;break;case 7:rawX=width-1-y;rawY=height-1-x;break;case 8:rawX=width-1-y;rawY=x;break;default:break;}return rawY*width+rawX;
    }
    static byte[] rgba(int[] argb,int width,int height,int orientation,int x,int y,int outWidth,int outHeight)throws Failure{
        if(argb==null||argb.length!=(long)width*height)throw new Failure("MEDIA_ERROR");int ow=orientedWidth(width,height,orientation),oh=orientedHeight(width,height,orientation);dimensions(outWidth,outHeight);
        if(x<0||y<0||x>ow-outWidth||y>oh-outHeight)throw new Failure("INVALID_ARGUMENT");byte[] data=new byte[outWidth*outHeight*4];
        for(int row=0;row<outHeight;row++)for(int col=0;col<outWidth;col++){int color=argb[index(x+col,y+row,width,height,orientation)],alpha=color>>>24,offset=(row*outWidth+col)*4;data[offset]=(byte)(alpha==0?0:color>>>16);data[offset+1]=(byte)(alpha==0?0:color>>>8);data[offset+2]=(byte)(alpha==0?0:color);data[offset+3]=(byte)alpha;}return data;
    }
    static int[] argbRow(byte[] rgba,int width,int height,int stride,int row)throws Failure{
        dimensions(width,height);if(stride<width*4||stride%4!=0||(long)stride*height>MAX_BYTES||rgba==null||rgba.length!=(long)stride*height||row<0||row>=height)throw new Failure("INVALID_ARGUMENT");
        int[] colors=new int[width];for(int x=0;x<width;x++){int index=row*stride+x*4,alpha=rgba[index+3]&255;colors[x]=(alpha<<24)|(alpha==0?0:((rgba[index]&255)<<16)|((rgba[index+1]&255)<<8)|(rgba[index+2]&255));}return colors;
    }
    static void rgbaRow(int[] row,int encodedY,int width,int height,int orientation,int[] area,byte[] output)throws Failure{
        int ow=orientedWidth(width,height,orientation),oh=orientedHeight(width,height,orientation);if(row==null||row.length!=width||encodedY<0||encodedY>=height||area==null||area.length!=4||area[0]<0||area[1]<0||area[0]>ow-area[2]||area[1]>oh-area[3]||output.length!=(long)area[2]*area[3]*4)throw new Failure("INVALID_ARGUMENT");
        for(int rawX=0;rawX<width;rawX++){int x=rawX,y=encodedY;switch(orientation){case 2:x=width-1-rawX;break;case 3:x=width-1-rawX;y=height-1-encodedY;break;case 4:y=height-1-encodedY;break;case 5:x=encodedY;y=rawX;break;case 6:x=height-1-encodedY;y=rawX;break;case 7:x=height-1-encodedY;y=width-1-rawX;break;case 8:x=encodedY;y=width-1-rawX;break;default:break;}
            if(x<area[0]||y<area[1]||x>=area[0]+area[2]||y>=area[1]+area[3])continue;int color=row[rawX],alpha=color>>>24,offset=((y-area[1])*area[2]+x-area[0])*4;output[offset]=(byte)(alpha==0?0:color>>>16);output[offset+1]=(byte)(alpha==0?0:color>>>8);output[offset+2]=(byte)(alpha==0?0:color);output[offset+3]=(byte)alpha;}
    }
    private static long u32(byte[] bytes,int at)throws Failure{if(at<0||at>bytes.length-4)throw new Failure("MEDIA_ERROR");return ((long)(bytes[at]&255)<<24)|((long)(bytes[at+1]&255)<<16)|((long)(bytes[at+2]&255)<<8)|(bytes[at+3]&255);}
    static String container(byte[] bytes)throws Failure{
        if(bytes==null||bytes.length<8)throw new Failure("UNSUPPORTED");if(bytes.length>MAX_ENCODED)throw new Failure("RESOURCE_EXHAUSTED");
        if(u32(bytes,0)==0x89504e47L&&u32(bytes,4)==0x0d0a1a0aL){int offset=8;boolean header=false,end=false;
            while(offset<=bytes.length-12){long count=u32(bytes,offset),type=u32(bytes,offset+4);if(count>bytes.length-offset-12||!header&&(type!=0x49484452L||count!=13))throw new Failure("MEDIA_ERROR");
                if(type==0x6163544cL)throw new Failure("UNSUPPORTED");if(!header){long width=u32(bytes,offset+8),height=u32(bytes,offset+12);if(width>Integer.MAX_VALUE||height>Integer.MAX_VALUE)throw new Failure("RESOURCE_EXHAUSTED");dimensions((int)width,(int)height);if((bytes[offset+16]&255)>8)throw new Failure("UNSUPPORTED");header=true;}
                offset+=(int)count+12;if(type==0x49454e44L){end=count==0;break;}}
            if(!header||!end)throw new Failure("MEDIA_ERROR");return "image/png";
        }
        if((bytes[0]&255)!=255||(bytes[1]&255)!=216)throw new Failure("UNSUPPORTED");int offset=2;
        while(offset<bytes.length-1){if((bytes[offset++]&255)!=255)throw new Failure("MEDIA_ERROR");while(offset<bytes.length&&(bytes[offset]&255)==255)offset++;if(offset>=bytes.length)throw new Failure("MEDIA_ERROR");int marker=bytes[offset++]&255;
            if(marker==0xda||marker==0xd9)return "image/jpeg";if(marker==1||marker>=0xd0&&marker<=0xd7)continue;if(offset>bytes.length-2)throw new Failure("MEDIA_ERROR");int length=((bytes[offset]&255)<<8)|(bytes[offset+1]&255);if(length<2||length>bytes.length-offset)throw new Failure("MEDIA_ERROR");
            if(marker==0xe2&&length>=6&&u32(bytes,offset+2)==0x4d504600L)throw new Failure("UNSUPPORTED");
            if(marker>=0xc0&&marker<=0xcf&&marker!=0xc4&&marker!=0xc8&&marker!=0xcc){if(length<8)throw new Failure("MEDIA_ERROR");if((bytes[offset+2]&255)!=8)throw new Failure("UNSUPPORTED");dimensions(((bytes[offset+5]&255)<<8)|(bytes[offset+6]&255),((bytes[offset+3]&255)<<8)|(bytes[offset+4]&255));}offset+=length;}
        throw new Failure("MEDIA_ERROR");
    }
}
