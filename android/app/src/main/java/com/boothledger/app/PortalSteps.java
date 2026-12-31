package com.boothledger.app;

/** Fixed report sequence used by automated and assisted export; no account-specific details. */
final class PortalSteps {
    static int group(int stage) { return stage<=4?0:stage<=7?1:2; }
    static int waitStage(int group) {return 4+group*3;}
    static String name(int group) {return group==0?"Inventory":group==1?"Pending payouts":"Payout history";}
    static String phase(int stage) {
        switch(stage) {
            case 0:return "opening or submitting sign-in";
            case 1:return "opening Inventory after sign-in";
            case 2:return "opening Inventory More menu";
            case 3:return "finding Inventory Export";
            case 4:return "waiting for Inventory CSV";
            case 5:return "opening Payout";
            case 6:return "finding Pending payouts Export";
            case 7:return "waiting for Pending payouts CSV";
            case 8:return "opening Payout History";
            case 9:return "finding Payout history Export";
            case 10:return "waiting for Payout history CSV";
            default:return "validating all three reports";
        }
    }
    static String instructions(int group) {
        return group==0?"In the portal, open Inventory → More → Export. Wait for the app to advance.":
            group==1?"In the portal, open Payout → Export (full report). Wait for the app to advance.":
            "In the portal, open Payout History → Export (full report). Wait for validation.";
    }
}
