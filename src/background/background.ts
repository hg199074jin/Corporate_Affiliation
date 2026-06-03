import { registerMessageRouter } from "./messaging";

registerMessageRouter();

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
    // Older Chrome versions may not support this behavior yet.
  });
});
