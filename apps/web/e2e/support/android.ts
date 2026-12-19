/**
 * Minimal adb driver for the Android user-guide screenshots: find on-screen
 * elements through `uiautomator dump`, tap them, type text, and save screenshots.
 * Used by `user-guide.capture.ts` when `ANDROID_SERIAL` names a running emulator
 * with the ReadWise release APK installed.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

export const ANDROID_PACKAGE = "com.readwise.mobile";

type UiNode = { text: string; desc: string; className: string; x: number; y: number };

const adbPath = path.join(process.env.ANDROID_HOME ?? path.join(process.env.HOME ?? "", "Android/Sdk"), "platform-tools/adb");

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AndroidDevice {
  constructor(private readonly serial: string) {}

  adb(...args: string[]): string {
    return execFileSync(adbPath, ["-s", this.serial, ...args], { encoding: "utf8", maxBuffer: 64 << 20 });
  }

  nodes(): UiNode[] {
    this.adb("shell", "uiautomator", "dump", "/sdcard/readwise-ui.xml");
    const xml = this.adb("shell", "cat", "/sdcard/readwise-ui.xml");
    return [...xml.matchAll(/<node [^>]*>/g)].map(([tag]) => {
      const attr = (name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? "";
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = attr("bounds").match(/\d+/g)?.map(Number) ?? [];
      return { text: attr("text"), desc: attr("content-desc"), className: attr("class"), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1 };
    });
  }

  /**
   * Waits until an element whose text or description matches `label` is on
   * screen. A freshly booted, busy emulator can raise a "… isn't responding"
   * dialog over the app; it is dismissed with Wait. A dump that fails (the UI
   * never went idle, as while a web view starts) counts as not found yet.
   */
  async find(label: string | RegExp, timeoutMs = 60_000): Promise<UiNode> {
    const matches = (value: string) => (typeof label === "string" ? value === label : label.test(value));
    for (const deadline = Date.now() + timeoutMs; ; await sleep(1_000)) {
      let nodes: UiNode[] = [];
      try {
        nodes = this.nodes();
      } catch (error) {
        if (Date.now() > deadline) throw error;
        continue;
      }
      const node = nodes.find((candidate) => matches(candidate.text) || matches(candidate.desc));
      if (node) return node;
      const wait = nodes.some((candidate) => candidate.text.endsWith("isn't responding")) && nodes.find((candidate) => candidate.text === "Wait");
      if (wait) this.adb("shell", "input", "tap", String(wait.x), String(wait.y));
      if (Date.now() > deadline) throw new Error(`Android element not found: ${label}`);
    }
  }

  async tap(label: string | RegExp): Promise<void> {
    const node = await this.find(label);
    this.adb("shell", "input", "tap", String(node.x), String(node.y));
  }

  /**
   * Long-presses the element matching `label`, `dy` pixels from its center
   * (in a web view this selects the word under the press).
   */
  async longPress(label: string | RegExp, dy = 0): Promise<void> {
    const node = await this.find(label);
    const y = String(node.y + dy);
    this.adb("shell", "input", "swipe", String(node.x), y, String(node.x), y, "900");
  }

  /** Types into the text field labelled `label`. */
  async fill(label: string, value: string): Promise<void> {
    const field = this.nodes().find((node) => node.desc === label && node.className.endsWith("EditText")) ?? (await this.find(label));
    this.adb("shell", "input", "tap", String(field.x), String(field.y));
    this.adb("shell", "input", "text", value.replaceAll(" ", "%s"));
  }

  /** Scrolls the current screen back to its top. */
  scrollToTop(): void {
    for (let swipe = 0; swipe < 3; swipe++) this.adb("shell", "input", "swipe", "360", "500", "360", "1500", "150");
  }

  back(): void {
    this.adb("shell", "input", "keyevent", "KEYCODE_BACK");
  }

  hideKeyboard(): void {
    this.adb("shell", "input", "keyevent", "KEYCODE_ESCAPE");
  }

  async screenshot(file: string): Promise<void> {
    await sleep(1_500);
    writeFileSync(file, execFileSync(adbPath, ["-s", this.serial, "exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 }));
  }

  /** A phone-sized display and a clean status bar (fixed clock, no notifications). */
  prepareDisplay(): void {
    this.adb("shell", "wm", "size", "720x1600");
    this.adb("shell", "wm", "density", "320");
    this.adb("shell", "settings", "put", "global", "sysui_demo_allowed", "1");
    const demo = (command: string, ...extras: string[]) =>
      this.adb("shell", "am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command", command, ...extras);
    demo("enter");
    demo("clock", "-e", "hhmm", "0941");
    demo("notifications", "-e", "visible", "false");
    demo("battery", "-e", "level", "100", "-e", "plugged", "false");
    demo("network", "-e", "wifi", "show", "-e", "level", "4");
  }

  restoreDisplay(): void {
    this.adb("shell", "am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command", "exit");
    this.adb("shell", "wm", "size", "reset");
    this.adb("shell", "wm", "density", "reset");
  }

  /** Starts the app with no saved session. */
  launchFresh(): void {
    this.adb("shell", "pm", "clear", ANDROID_PACKAGE);
    this.adb("shell", "monkey", "-p", ANDROID_PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  }
}
