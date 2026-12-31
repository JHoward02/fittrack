// Executed only in the selected portal's top document. No Android interface is installed there.
(function () {
  'use strict';
  const clean = value => String(value || '').trim().replace(/\s+/g,' ').toLowerCase();
  const visible = el => {
    const style = getComputedStyle(el), rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0 && !el.disabled;
  };
  const only = els => {
    const matches = Array.from(els).filter(visible);
    return matches.length === 1 ? matches[0] : null;
  };
  const findInput = selectors => {
    for (const s of selectors) { const found = only(document.querySelectorAll(s)); if (found) return found; }
    return null;
  };
  const labelInput = pattern => only(Array.from(document.querySelectorAll('label')).filter(e => pattern.test(clean(e.textContent))).map(e => e.control || e.querySelector('input')).filter(Boolean));
  const control = name => {
    const wanted = clean(name);
    const candidates = Array.from(document.querySelectorAll('button,a,[role="button"],[role="menuitem"],[role="link"],input[type="submit"],input[type="button"]'));
    const match = el => [el.getAttribute('aria-label'),el.getAttribute('title'),el.value,el.innerText,el.textContent].some(s => clean(s) === wanted);
    const actionable = only(candidates.filter(match));
    if (actionable) return actionable;
    if (candidates.filter(el => visible(el) && match(el)).length > 1) return null;
    return only(Array.from(document.querySelectorAll('span,li,div')).filter(el => !el.children.length && match(el)));
  };
  const setInput = (el,value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    setter.call(el,value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const MAX=20*1024*1024;
  const sameBlob=url=>{
    try {return typeof url==='string'&&url.startsWith('blob:')&&new URL(url).origin===location.origin;}
    catch {return false;}
  };
  // Only retain same-origin Blob objects created after arming an actual export.
  // A portal is free to revoke its object URL immediately after triggering the download.
  const retain=(url,blob)=>{
    const cap=window.__boothCapture;
    if(!cap||cap.state!=='idle'||!sameBlob(url)||!(blob instanceof Blob))return;
    if(blob.size>MAX)return;
    while(cap.retained.size>=8 || cap.total+blob.size>2*MAX) {
      const oldest=cap.retained.keys().next().value;
      if(oldest===undefined)return;
      cap.total-=cap.retained.get(oldest).size;cap.retained.delete(oldest);
    }
    cap.retained.set(url,blob);cap.total+=blob.size;
  };
  const decodeBlob=async blob=>{
    if(blob.size===0)throw Error('empty');
    if(blob.size>MAX)throw Error('large');
    const bytes=new Uint8Array(await blob.arrayBuffer());
    let encoding='utf-8',offset=0;
    if(bytes[0]===0xff&&bytes[1]===0xfe){encoding='utf-16le';offset=2;}
    else if(bytes[0]===0xfe&&bytes[1]===0xff){encoding='utf-16be';offset=2;}
    let value;
    try{value=new TextDecoder(encoding,{fatal:true}).decode(bytes.subarray(offset));}
    catch{throw Error('encoding');}
    if(value.includes('\0'))throw Error('encoding');
    return value;
  };
  const captureBlob=(url)=>{
    if(!sameBlob(url))return;
    const cap=window.__boothCapture;
    if(!cap||cap.state!=='idle')return;
    cap.state='pending';
    const retained=cap.retained.get(url);
    (async()=>{
      let blob=retained;
      if(!blob) {
        try{const response=await fetch(url);if(response.ok===false)throw Error();blob=await response.blob();}
        catch{throw Error('unavailable');}
      }
      // MIME and filenames are advisory: the native layer checks the expected CSV headers
      // and the trusted data engine subsequently validates every row and all three exports.
      return await decodeBlob(blob);
    })().then(value=>{
      if(window.__boothCapture!==cap)return;
      cap.text=value;cap.state='ready';cap.retained.clear();cap.total=0;
    }).catch(error=>{
      if(window.__boothCapture!==cap)return;
      cap.state='error';cap.reason=['empty','large','encoding','unavailable'].includes(error.message)?error.message:'read';
      cap.retained.clear();cap.total=0;
    });
  };
  // Preserve original browser behavior. The hook retains only the generated object, never
  // prevents normal download/revocation, and is active solely for an armed export.
  try {
    const create=URL.createObjectURL;
    if(typeof create==='function') URL.createObjectURL=function(blob){
      const url=Reflect.apply(create,this,arguments);retain(url,blob);return url;
    };
  } catch {}
  try {
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      if(this.hasAttribute('download'))captureBlob(this.href);
      return Reflect.apply(click,this,arguments);
    };
  } catch {}
  window.__boothPortal = {
    login(username,password) {
      if (control('Inventory')) return {state:'already'};
      const user = labelInput(/^(email( address)?|user\s*name|login)$/i) || findInput(['input[autocomplete="username"]','input[type="email"]','input[name="username"],input[name="email"]']);
      const pass = labelInput(/^password$/i) || findInput(['input[type="password"]']);
      const button = control('Log in') || control('Login') || control('Sign in') || only(document.querySelectorAll('button[type="submit"],input[type="submit"]'));
      if (!user || !pass || !button) return {state:'wait'};
      const form = pass.form || user.form;
      if (user.form && pass.form && user.form !== pass.form) return {state:'wait'};
      if (form) {
        try {
          const url = new URL(button.getAttribute('formaction') || form.action, location.origin);
          if (url.origin !== location.origin || url.username || url.password) return {state:'unsafeForm',origin:url.origin};
          if (button.form && button.form !== form) return {state:'wait'};
        } catch { return {state:'unsafeForm',origin:''}; }
      }
      setInput(user,username); setInput(pass,password); button.click(); return {state:'ok'};
    },
    click(name) {
      const target=control(name);
      if(!target)return {state:'wait',reason:'control-not-found'};
      target.click();return {state:'ok'};
    },
    arm(ticket) {
      window.__boothCapture={state:'idle',ticket,retained:new Map(),total:0};
      if (!window.__boothCaptureListener) {
        document.addEventListener('click',e=>{
          const a=e.target?.closest?.('a[href]');
          if(a && a.href.startsWith('blob:'))captureBlob(a.href);
        },true);
        window.__boothCaptureListener=true;
      }
      return {state:'ok'};
    },
    ensureArmed(ticket) {
      if(!window.__boothCapture || window.__boothCapture.ticket!==ticket) this.arm(ticket);
      return {state:'ok'};
    },
    clickExport(ticket) {
      this.ensureArmed(ticket);
      const cap=window.__boothCapture;
      if(cap.requested || cap.state!=='idle')return {state:'ok'};
      const target=control('Export');
      if(!target)return {state:'wait',reason:'control-not-found'};
      cap.requested=true;
      target.click();return {state:'ok'};
    },
    blob(url){captureBlob(url);return {state:'ok'};},
    read(offset) {
      const cap=window.__boothCapture;
      if(!cap)return {state:'wait',reason:'capture-not-armed'};
      if(cap.state==='idle')return {state:'wait',reason:'awaiting-download'};
      if(cap.state==='pending')return {state:'wait',reason:'reading-download'};
      if(cap.state==='error')return {state:'error',reason:cap.reason};
      let end=Math.min(offset+32000,cap.text.length);
      if(end<cap.text.length&&/[\uD800-\uDBFF]/.test(cap.text.charAt(end-1)))end--;
      return {state:'part',chunk:cap.text.slice(offset,end),next:end,done:end===cap.text.length};
    }
  };
})();
