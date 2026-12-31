package com.boothledger.app;
public final class PortalStepsTest {
    public static void main(String[] args) {
        for(int s=1;s<=10;s++) {
            int group=PortalSteps.group(s);
            if(group!=(s<=4?0:s<=7?1:2))throw new AssertionError("group for stage "+s);
            int wait=PortalSteps.waitStage(group);
            if(PortalSteps.group(wait)!=group || !PortalSteps.phase(wait).contains(PortalSteps.name(group)))
                throw new AssertionError("Incorrect assisted step "+s);
            if(!PortalSteps.instructions(group).contains("Export"))throw new AssertionError("Instructions");
        }
        System.out.println("Portal steps passed");
    }
}
