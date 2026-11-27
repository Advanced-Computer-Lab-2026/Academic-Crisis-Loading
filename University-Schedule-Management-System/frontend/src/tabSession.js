// Tells a refreshed tab from a duplicated one.
// sessionStorage survives a refresh, but browsers also copy it into a duplicated tab, so both would look signed in.
// Each tab keeps an id in sessionStorage and answers other tabs that ask about it. On load, a tab with a session asks
// "is my id in use?": a duplicate gets an answer from the tab it was copied from; a refresh does not (the old page is gone).
const KEY = 'ussmTabId';
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('ussm-tabs');

let tabId = sessionStorage.getItem(KEY);

// Answer other tabs that ask whether this tab's id is in use.
channel?.addEventListener('message', event => {
  if (event.data?.type === 'probe' && tabId && event.data.id === tabId) channel.postMessage({ type: 'taken', nonce: event.data.nonce });
});

function takeNewId() {
  tabId = newId();
  sessionStorage.setItem(KEY, tabId);
}

// Resolves true when this tab is a copy of another open tab. Either way this tab ends up with an id of its own.
export function isDuplicateTab(timeout = 250) {
  if (!channel || !tabId) { takeNewId(); return Promise.resolve(false); }
  return new Promise(resolve => {
    const nonce = newId();
    const finish = duplicate => { channel.removeEventListener('message', onMessage); clearTimeout(timer); if (duplicate) takeNewId(); resolve(duplicate); };
    const onMessage = event => { if (event.data?.type === 'taken' && event.data.nonce === nonce) finish(true); };
    const timer = setTimeout(() => finish(false), timeout);
    channel.addEventListener('message', onMessage);
    channel.postMessage({ type: 'probe', id: tabId, nonce });
  });
}
