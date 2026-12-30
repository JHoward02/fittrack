package com.boothledger.app;

/** Main-frame navigation readiness, separate from the network origin allowlist. */
final class PortalNavigation {
    enum Decision { WAIT, READY, BLOCK }
    private final String origin;
    private boolean committed;
    PortalNavigation(String origin){this.origin=origin;}
    void started(){committed=false;}
    void committed(String address){if(PortalAddress.allowed(origin,address))committed=true;}
    Decision evaluate(String page) {
        if(PortalAddress.blankPage(page))return Decision.WAIT;
        if(!PortalAddress.allowed(origin,page))return Decision.BLOCK;
        return committed?Decision.READY:Decision.WAIT;
    }
}
