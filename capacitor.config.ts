import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  // Reverse-domain style app ID. You can change "com.bhavionweb.dairybook"
  // to anything you like, but do it BEFORE the first native build —
  // changing it afterwards requires regenerating the android/ios folders.
  appId: "com.bhavionweb.dairybook",
  appName: "DairyBook",
  // Offline-first: DO NOT set server.url. If it's set, the native shell just
  // loads that live URL in a WebView, so the app needs internet to even open
  // — regardless of how offline-capable the app's own code is.
  // `npm run build` (TanStack Start + nitro) outputs to .output/public;
  // that's what gets bundled into the APK/IPA and is verified by CI before
  // `cap sync` runs — see .github/workflows/android-apk.yml.
  webDir: ".output/public",
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: "automatic",
  },
};

export default config;
