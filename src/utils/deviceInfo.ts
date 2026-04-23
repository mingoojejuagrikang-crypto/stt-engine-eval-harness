export type DeviceTier = "iphone" | "android" | "laptop";

const standaloneMatch =
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

export function getDeviceInfo(): Record<string, unknown> {
  const userAgent = navigator.userAgent;
  const lowerUserAgent = userAgent.toLowerCase();
  const isIPhone = /iphone/i.test(userAgent);
  const isIPad = /ipad/i.test(userAgent);
  const isAndroid = /android/i.test(userAgent);

  let osName = "unknown";
  if (isIPhone || isIPad) {
    osName = "iOS";
  } else if (isAndroid) {
    osName = "Android";
  } else if (lowerUserAgent.includes("mac os x")) {
    osName = "macOS";
  } else if (lowerUserAgent.includes("windows")) {
    osName = "Windows";
  }

  let browserName = "unknown";
  if (lowerUserAgent.includes("edg/")) {
    browserName = "Edge";
  } else if (lowerUserAgent.includes("chrome/") && !lowerUserAgent.includes("edg/")) {
    browserName = "Chrome";
  } else if (lowerUserAgent.includes("safari/") && !lowerUserAgent.includes("chrome/")) {
    browserName = "Safari";
  } else if (lowerUserAgent.includes("firefox/")) {
    browserName = "Firefox";
  }

  return {
    userAgent,
    browserName,
    osName,
    platform: navigator.platform,
    language: navigator.language,
    online: navigator.onLine,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    pixelRatio: window.devicePixelRatio,
    standalone: standaloneMatch,
    isIOS: isIPhone || isIPad,
    isAndroid,
  };
}

export function getDeviceTier(deviceInfo: Record<string, unknown>): DeviceTier {
  if (deviceInfo.isIOS === true || deviceInfo.platform === "iPhone") {
    return "iphone";
  }
  if (deviceInfo.isAndroid === true) {
    return "android";
  }
  return "laptop";
}

