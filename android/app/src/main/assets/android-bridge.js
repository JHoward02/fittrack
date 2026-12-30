// Loaded only in the trusted local Booth Ledger WebView; no third-party page receives this bridge.
(() => {
  if (!window.BoothNative) return;
  window.boothConnector = Object.freeze({
    status: async () => JSON.parse(BoothNative.status()),
    enable: async () => JSON.parse(BoothNative.enable()),
    disable: async () => JSON.parse(BoothNative.disable()),
    sync: async ({mall, username, password}) => {
      const start = JSON.parse(BoothNative.startSync(JSON.stringify({mall, username, password})));
      if (start.error) return start;
      const pieces = [];
      let offset = 0;
      const deadline = Date.now() + 240000;
      while (Date.now() < deadline) {
        const result = JSON.parse(BoothNative.readResult(start.id, offset));
        if (result.error) return result;
        if (result.state === 'pending') {
          await new Promise(resolve => setTimeout(resolve, 200));
          continue;
        }
        if (result.state !== 'part' || !Number.isInteger(result.next) || result.next < offset) throw Error('Invalid mobile connector response.');
        pieces.push(result.chunk);
        offset = result.next;
        if (result.done) return JSON.parse(pieces.join(''));
      }
      BoothNative.cancel(start.id);
      return {error:'Ricochet sync timed out.'};
    }
  });
})();
