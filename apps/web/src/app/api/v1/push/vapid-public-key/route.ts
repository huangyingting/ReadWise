import { endpoints } from "@readwise/contracts";
import { defineV1Route } from "@/lib/api/define-route";
import { vapidPublicKey } from "@/lib/push/provider";

/** Public: the VAPID public key is not sensitive. */
export const GET = defineV1Route(endpoints.getVapidPublicKey, async () => {
  const publicKey = vapidPublicKey();
  return publicKey ? { configured: true as const, publicKey } : { configured: false as const };
});
