import type { DeviceScanner } from "@tcg/client-runtime/library";

// Import once the scanner opens. Offline scans reuse the loaded JS module
// and the verified local package, without going through the server API.
export const browserScanner: DeviceScanner = {
  async recognize(...args) {
    return (await import("./workspace-scanner")).scanner.recognize(...args);
  },
  async diagnostics(...args) {
    return (await import("./workspace-scanner")).scanner.diagnostics(...args);
  },
  async footer(...args) {
    return (await import("./workspace-scanner")).scanner.footer(...args);
  },
  async remove(game) {
    return (await import("./workspace-scanner")).scanner.remove(game);
  },
};
