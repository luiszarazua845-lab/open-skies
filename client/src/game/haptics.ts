// Haptic feedback on iPhone/iPad (Taptic Engine) and Android, through Capacitor. Silent in a browser.
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";

const native = Capacitor.isNativePlatform();
let last = 0;

export function haptic(kind: "light" | "medium" | "heavy" | "success" | "warning") {
  if (!native) return;
  const now = performance.now();
  // Rapid fire would otherwise buzz continuously.
  if (kind === "light" && now - last < 90) return;
  last = now;
  if (kind === "success") void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
  else if (kind === "warning") void Haptics.notification({ type: NotificationType.Warning }).catch(() => undefined);
  else void Haptics.impact({ style: kind === "heavy" ? ImpactStyle.Heavy : kind === "medium" ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => undefined);
}
