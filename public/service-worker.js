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
