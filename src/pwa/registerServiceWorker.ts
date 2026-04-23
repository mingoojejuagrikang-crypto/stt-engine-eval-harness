export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  const serviceWorkerUrl = `${import.meta.env.BASE_URL}sw.js`;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(serviceWorkerUrl).catch((error: unknown) => {
      console.error("Failed to register service worker", error);
    });
  });
}
