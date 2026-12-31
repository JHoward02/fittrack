package com.boothledger.app;

import java.nio.ByteBuffer;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Validate an export's encoding and expected header, not its advisory MIME or filename. */
final class PortalCsv {
    private static final String[][] REQUIRED = {
        {"product id","sku","name","category","in stock","agreed price","aged price","quantity","inventory","consignor %"},
        {"item","sale#","agreed","cost/split","aged price","discounts","sold date","amount"},
        {"item","sale","agreed","cost/split","aged price","discounts","paid","sold","amount","check#"}
    };
    private PortalCsv() {}
    static String decode(byte[] bytes) throws Exception {
        Charset charset=StandardCharsets.UTF_8;
        int offset=0;
        if(bytes.length>=2&&(bytes[0]&255)==255&&(bytes[1]&255)==254){charset=StandardCharsets.UTF_16LE;offset=2;}
        else if(bytes.length>=2&&(bytes[0]&255)==254&&(bytes[1]&255)==255){charset=StandardCharsets.UTF_16BE;offset=2;}
        String value=charset.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes,offset,bytes.length-offset)).toString();
        if(value.indexOf(0)>=0)throw new Exception("Unsupported text encoding");
        return value;
    }
    /** Decode an inline CSV download delivered by the selected WebView, without fetching or navigating. */
    static String decodeDataUrl(String url) throws Exception {
        int max=20*1024*1024;
        if(url==null||url.length()>3*max+1024||!url.startsWith("data:"))throw new Exception("Invalid inline export");
        int comma=url.indexOf(',');
        if(comma<0||comma>1024)throw new Exception("Invalid inline export metadata");
        String metadata=url.substring(5,comma).toLowerCase(Locale.ROOT);
        String mime=metadata.split(";",2)[0];
        if(!java.util.Arrays.asList("","text/csv","application/csv","text/plain","application/octet-stream","application/vnd.ms-excel").contains(mime))
            throw new Exception("Unsupported inline export type");
        boolean base64=metadata.endsWith(";base64");
        int limit=base64?((max+2)/3)*4:max;
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        for(int i=comma+1;i<url.length();i++){
            char c=url.charAt(i);
            if(c=='%'){
                if(i+2>=url.length())throw new Exception("Invalid inline escape");
                int hi=Character.digit(url.charAt(++i),16),lo=Character.digit(url.charAt(++i),16);
                if(hi<0||lo<0)throw new Exception("Invalid inline escape");
                out.write(hi*16+lo);
            }else if(c<128)out.write(c);
            else {
                int cp=url.codePointAt(i);
                byte[] bytes=new String(Character.toChars(cp)).getBytes(StandardCharsets.UTF_8);
                out.write(bytes); if(cp>65535)i++;
            }
            if(out.size()>limit)throw new Exception("Inline export too large");
        }
        byte[] bytes=out.toByteArray();
        if(base64)bytes=Base64.getDecoder().decode(bytes);
        if(bytes.length==0||bytes.length>max)throw new Exception("Inline export size");
        return decode(bytes);
    }
    static boolean headerMatches(String text,int group) {
        if(text==null||text.isEmpty()||group<0||group>=REQUIRED.length)return false;
        int i=text.charAt(0)=='\uFEFF'?1:0;
        ArrayList<String> fields=new ArrayList<>();
        StringBuilder field=new StringBuilder();
        boolean quoted=false,closed=false;
        // Headers are small. Bounded scan prevents huge arbitrary content from being accepted.
        for(;i<text.length()&&i<32768;i++) {
            char c=text.charAt(i);
            if(quoted){
                if(c=='"'){
                    if(i+1<text.length()&&text.charAt(i+1)=='"'){field.append('"');i++;}
                    else{quoted=false;closed=true;}
                } else field.append(c);
                continue;
            }
            if(c==','||c=='\r'||c=='\n'){
                fields.add(field.toString());field.setLength(0);closed=false;
                if(c!=',')break;
                continue;
            }
            if(c=='"'&&field.length()==0&&!closed){quoted=true;continue;}
            if(closed){if(Character.isWhitespace(c))continue;return false;}
            if(c=='"')return false;
            field.append(c);
        }
        if(quoted||i>=32768)return false;
        if(i==text.length())fields.add(field.toString());
        Set<String> names=new HashSet<>();
        for(String f:fields){
            String key=f.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+"," ");
            if(!key.isEmpty()&&!names.add(key))return false;
        }
        for(String expected:REQUIRED[group])if(!names.contains(expected))return false;
        return true;
    }
}
