// Evaluated before any portal action. An opaque startup document is never sent credentials.
(function(expectedOrigin) {
    const current=window.location.origin;
    if(!current || current==='null' || current==='about:blank')return {state:'wait',reason:'document-origin-unavailable'};
    if(current!==expectedOrigin)return {state:'wrongOrigin',origin:current};
    if(!document.documentElement || document.readyState==='loading')return {state:'wait',reason:'document-loading'};
    return {state:'ready'};
})
