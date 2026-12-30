package com.boothledger.app;
public final class PortalAddressTest {
    private static final String MALL="https://examplemall.ricoconsign.com";
    private static void check(boolean value){if(!value)throw new AssertionError();}
    public static void main(String[] args){
        check(PortalAddress.allowed(MALL,MALL+"/login"));
        check(PortalAddress.allowed(MALL,"https://EXAMPLEMALL.ricoconsign.com:443/inventory"));
        for(String invalid:new String[]{"https://other.ricoconsign.com/login","http://examplemall.ricoconsign.com","https://examplemall.ricoconsign.com:444","https://user:pass@examplemall.ricoconsign.com","https://examplemall.ricoconsign.com.evil.invalid","intent://foo","about:blank",""})check(!PortalAddress.allowed(MALL,invalid));
        check(PortalAddress.display("https://name:password@other.ricoconsign.com/path?token=secret#hidden").equals("https://other.ricoconsign.com"));
        check(PortalAddress.display("https://other.invalid:444/path").equals("https://other.invalid:444"));
        check(PortalAddress.display("intent://foo/password?token=secret").equals("(intent navigation)"));
        check(PortalAddress.display("not a URL").equals("(unavailable)"));
        for(String blank:new String[]{null,"","null","about:blank","about:blank#startup"}) {
            check(PortalAddress.blankPage(blank));
            check(!PortalAddress.allowed(MALL,blank));
        }
        check(!PortalAddress.blankPage("https://other.invalid"));
        PortalNavigation nav=new PortalNavigation(MALL);
        check(nav.evaluate(null)==PortalNavigation.Decision.WAIT);
        check(nav.evaluate(MALL+"/login")==PortalNavigation.Decision.WAIT);
        nav.committed("about:blank");
        check(nav.evaluate(MALL+"/login")==PortalNavigation.Decision.WAIT);
        nav.committed(MALL+"/login");
        check(nav.evaluate(MALL+"/login")==PortalNavigation.Decision.READY);
        check(nav.evaluate("about:blank")==PortalNavigation.Decision.WAIT);
        check(nav.evaluate("https://other.invalid")==PortalNavigation.Decision.BLOCK);
        nav.started();
        check(nav.evaluate(MALL+"/inventory")==PortalNavigation.Decision.WAIT);
        nav.committed(MALL+"/inventory");
        check(nav.evaluate(MALL+"/inventory")==PortalNavigation.Decision.READY);
        System.out.println("Java portal origin, redacted diagnostics and committed navigation tests passed");
    }
}
