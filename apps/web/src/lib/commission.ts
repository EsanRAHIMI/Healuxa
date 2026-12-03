import "server-only";

import { unwrap } from "@healuxa/api-client";

import { anonymousApi } from "@/lib/api";

/** Healuxa's commission in basis points, as payment-service applies it (10% unless configured otherwise). */
export async function platformCommissionBps(): Promise<number> {
  try {
    const config = await unwrap((await anonymousApi()).payment.GET("/payments/config"));
    return config.platform_fee?.rate_bps ?? 1000;
  } catch {
    return 1000;
  }
}
