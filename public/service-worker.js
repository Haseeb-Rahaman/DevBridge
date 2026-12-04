// Enables docked Chrome Side Panel on toolbar icon click (user-approved OD-21).
function configureSidePanelBehavior() {
  const ext = globalThis.chrome;
  if (ext && ext.sidePanel && ext.sidePanel.setPanelBehavior) {
    ext.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  }
}

configureSidePanelBehavior();

const runtime = globalThis.chrome && globalThis.chrome.runtime;
if (runtime && runtime.onInstalled) {
  runtime.onInstalled.addListener(() => {
    configureSidePanelBehavior();
  });
}

function notifySidePanelTabChanged(tabId) {
  const ext = globalThis.chrome;
  if (ext && ext.runtime && ext.runtime.sendMessage) {
    ext.runtime.sendMessage({ type: 'devbridge:tab-changed', tabId }).catch(() => undefined);
  }
}

const tabsApi = globalThis.chrome && globalThis.chrome.tabs;
if (tabsApi && tabsApi.onActivated) {
  tabsApi.onActivated.addListener((info) => {
    notifySidePanelTabChanged(info.tabId);
  });
}
if (tabsApi && tabsApi.onUpdated) {
  tabsApi.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'complete' || typeof changeInfo.url === 'string') {
      notifySidePanelTabChanged(tabId);
    }
  });
}
