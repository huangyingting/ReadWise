import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes";
import * as WebBrowser from "expo-web-browser";

/** Only the generated reader document loads inside a WebView; links open in the browser. */
export function handleReaderNavigation(request: ShouldStartLoadRequest): boolean {
  if (request.url === "about:blank" || request.url.startsWith("data:")) return true;
  if (/^https?:\/\//i.test(request.url)) void WebBrowser.openBrowserAsync(request.url);
  return false;
}
