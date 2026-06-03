import "./sidepanel.css";

const statusElement = document.querySelector<HTMLParagraphElement>("#sidepanel-status");
const openDetailButton = document.querySelector<HTMLButtonElement>("#open-detail");

statusElement?.setAttribute("data-ready", "true");

openDetailButton?.addEventListener("click", () => {
  const detailUrl = chrome.runtime.getURL("src/detail/detail.html");
  chrome.tabs.create({ url: detailUrl });
});
