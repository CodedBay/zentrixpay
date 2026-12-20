import { createIpRateLimiter, createWalletRateLimiter } from "../middleware/rateLimit.js";
import { config } from "../config.js";
import { getRateLimitStore } from "../lib/rateLimit/index.js";
import type { RequestHandler } from "express";

const store = getRateLimitStore();

export const publishIpRateLimit: RequestHandler = createIpRateLimiter(
  store,
  "publish",
  config.RATE_LIMIT_PUBLISH_IP_MAX,
  config.RATE_LIMIT_PUBLISH_IP_WINDOW_MS,
  "publish_ip",
);

export const publishWalletRateLimit: RequestHandler = createWalletRateLimiter(
  store,
  "publish",
  config.RATE_LIMIT_PUBLISH_WALLET_MAX,
  config.RATE_LIMIT_PUBLISH_WALLET_WINDOW_MS,
  (req) => req.publisher?.walletAddress,
  "publish_wallet",
);

// Public publisher registration: each call mints an API key, so cap it per IP.
export const registerIpRateLimit: RequestHandler = createIpRateLimiter(
  store,
  "register",
  config.RATE_LIMIT_REGISTER_IP_MAX,
  config.RATE_LIMIT_REGISTER_IP_WINDOW_MS,
  "register_ip",
);

// Owner stats / call history and payer history reads (#328). Authenticated, but
// capped per IP so a leaked or guessed credential cannot be used to scrape or
// probe API ids at volume. Runs before auth so failed attempts count too.
export const statsIpRateLimit: RequestHandler = createIpRateLimiter(
  store,
  "stats",
  config.RATE_LIMIT_STATS_IP_MAX,
  config.RATE_LIMIT_STATS_IP_WINDOW_MS,
  "stats_ip",
);
