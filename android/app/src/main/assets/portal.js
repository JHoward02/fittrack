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
  const captureBlob = (url,name,mime) => {
    if (typeof url !== 'string' || !url.startsWith('blob:') || new URL(url).origin !== location.origin) return;
    if (window.__boothCapture && window.__boothCapture.state !== 'idle') return;
    window.__boothCapture = {state:'pending'};
    fetch(url).then(async response => {
      const blob = await response.blob();
      if (blob.size > 20*1024*1024) throw Error('large');
      const type = blob.type || mime || '';
      if (!/\.csv(?:$|[";\s])/i.test(name || '') && !/csv/i.test(type)) throw Error('format');
      window.__boothCapture = {state:'ready',text:await blob.text()};
    }).catch(() => {window.__boothCapture={state:'error'};});
  };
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
      if(!target)return {state:'wait'};
      target.click();return {state:'ok'};
    },
    arm() {
      window.__boothCapture={state:'idle'};
      if (!window.__boothCaptureListener) {
        document.addEventListener('click',e=>{
          const a=e.target?.closest?.('a[href]');
          if(a && a.href.startsWith('blob:'))captureBlob(a.href,a.download,'');
        },true);
        window.__boothCaptureListener=true;
      }
      return {state:'ok'};
    },
    blob(url,name,mime){captureBlob(url,name,mime);return {state:'ok'};},
    read(offset) {
      const cap=window.__boothCapture;
      if(!cap||cap.state==='idle'||cap.state==='pending')return {state:'wait'};
      if(cap.state==='error')return {state:'error'};
      let end=Math.min(offset+32000,cap.text.length);
      if(end<cap.text.length&&/[\uD800-\uDBFF]/.test(cap.text.charAt(end-1)))end--;
      return {state:'part',chunk:cap.text.slice(offset,end),next:end,done:end===cap.text.length};
    }
  };
})();
