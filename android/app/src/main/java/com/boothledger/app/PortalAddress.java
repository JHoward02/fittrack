package com.boothledger.app;

import java.net.URI;
import java.util.Locale;

/** Strict origin policy. Diagnostic displays omit user info, URL paths, query strings and fragments. */
final class PortalAddress {
    private PortalAddress() {}
    // Android can report no URL or an initial about:blank document before a navigation commits.
    // These states are never approved network origins.
    static boolean blankPage(String address) {
        return address==null||address.isEmpty()||address.equals("null")||address.equals("about:blank")||address.startsWith("about:blank#");
    }
    static boolean allowed(String expected,String address) {
        try {
            URI u=new URI(address), origin=new URI(expected);
            return "https".equalsIgnoreCase(u.getScheme()) && origin.getHost().equalsIgnoreCase(u.getHost()) &&
                (u.getPort()==-1 || u.getPort()==443) && u.getRawUserInfo()==null;
        } catch(Exception ex) { return false; }
    }
    static String display(String address) {
        try {
            URI u=new URI(address);
            String scheme=u.getScheme();
            if(scheme==null)return "(unavailable)";
            scheme=scheme.toLowerCase(Locale.ROOT);
            if(!"https".equals(scheme)&&!"http".equals(scheme))return java.util.Arrays.asList("about","intent","market","data","blob","file").contains(scheme)?"("+scheme+" navigation)":"(non-web navigation)";
            String host=u.getHost();
            if(host==null||host.length()>253)return "("+scheme+" destination unavailable)";
            return scheme+"://"+host.toLowerCase(Locale.ROOT)+(u.getPort()!=-1?":"+u.getPort():"");
        } catch(Exception ex) { return "(unavailable)"; }
    }
}
