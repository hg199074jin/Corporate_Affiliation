const markerId = "corporate-affiliation-extension-content";

if (!document.getElementById(markerId)) {
  const marker = document.createElement("div");
  marker.id = markerId;
  marker.hidden = true;
  marker.dataset.extensionReady = "true";
  document.documentElement.appendChild(marker);
}
