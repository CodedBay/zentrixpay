import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { publishers } from "../db/schema.js";
import { generateApiKey, hashApiKey } from "../utils/crypto.js";
import { config } from "../config.js";
import { logger } from "../lib/logger.js";
import { sendSmtpMail, type MailMessage, type SmtpOptions } from "../lib/smtpTransport.js";

export async function registerPublisher(data: {
  name: string;
  email: string;
  walletAddress: string;
}) {
  const apiKey = generateApiKey();
  const apiKeyHash = hashApiKey(apiKey);

  const [publisher] = await db
    .insert(publishers)
    .values({
      name: data.name,
      email: data.email,
      walletAddress: data.walletAddress,
      apiKeyHash,
    })
    .returning();

  return { publisher, apiKey };
}

/**
 * Replace a publisher's API key. The new key is returned once; only its hash is
 * stored, so the old key stops authenticating as soon as this commits.
 */
export async function rotatePublisherKey(publisherId: string) {
  const apiKey = generateApiKey();
  const [publisher] = await db
    .update(publishers)
    .set({ apiKeyHash: hashApiKey(apiKey) })
    .where(eq(publishers.id, publisherId))
    .returning();
  return { publisher, apiKey };
}

export async function getPublisherById(id: string) {
  return db
    .select()
    .from(publishers)
    .where(eq(publishers.id, id))
    .then((rows) => rows[0] ?? null);
}

/**
 * Pluggable mail transport used for provider notifications (#470).
 * With SMTP_HOST set the default delivers over SMTP; otherwise it only logs.
 * Tests replace it with a fake through setMailTransport.
 */
export interface MailTransport {
  sendMail(options: MailMessage): Promise<void>;
}

/** SMTP transport configured from SMTP_* environment variables. */
export function createSmtpTransport(opts: SmtpOptions): MailTransport {
  return { sendMail: (message) => sendSmtpMail(opts, message) };
}

/** Logs instead of sending; used when no SMTP server is configured. */
export const logMailTransport: MailTransport = {
  async sendMail({ to, subject }) {
    logger.info(
      { event: "provider_notification_logged", to, subject },
      "SMTP_HOST unset; email not sent",
    );
  },
};

export function defaultMailTransport(): MailTransport {
  if (!config.SMTP_HOST) return logMailTransport;
  return createSmtpTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    user: config.SMTP_USER,
    password: config.SMTP_PASSWORD,
    from: config.SMTP_FROM,
    timeoutMs: config.SMTP_TIMEOUT_MS,
  });
}

let mailTransport: MailTransport | null = null;

/** Override the mail transport, e.g. with a fake in tests. Pass null to restore the default. */
export function setMailTransport(transport: MailTransport | null) {
  mailTransport = transport;
}

/** Send a plain-text notification email to a provider. */
export async function sendProviderNotification(
  email: string,
  subject: string,
  body: string,
): Promise<void> {
  mailTransport ??= defaultMailTransport();
  await mailTransport.sendMail({ to: email, subject, text: body });
}

/** Set whether a provider receives notification emails. */
export async function setNotificationsOptOut(publisherId: string, optOut: boolean) {
  const [publisher] = await db
    .update(publishers)
    .set({ notificationsOptOut: optOut })
    .where(eq(publishers.id, publisherId))
    .returning();
  return publisher ?? null;
}

// ── Listing notifications (#470) ─────────────────────────────────────────────

export type ListingEvent = "unlisted" | "relisted" | "ownership_lost";

type NotifiablePublisher = Pick<
  typeof publishers.$inferSelect,
  "id" | "email" | "name" | "notificationsOptOut"
>;

interface ListingState {
  id: string;
  name: string;
  listed: boolean;
  ownershipVerifiedAt: Date | null;
  archivedAt?: Date | null;
}

/**
 * The events implied by an API moving from `before` to `after`. Losing
 * ownership also unlists the API; only the ownership email is sent then,
 * since it explains both.
 */
export function listingEvents(before: ListingState, after: ListingState): ListingEvent[] {
  if (before.ownershipVerifiedAt && !after.ownershipVerifiedAt) return ["ownership_lost"];
  if (before.listed && !after.listed) return ["unlisted"];
  if (!before.listed && after.listed) return ["relisted"];
  return [];
}

function listingEmail(
  event: ListingEvent,
  publisher: NotifiablePublisher,
  api: ListingState,
): { subject: string; body: string } {
  const greeting = `Hi ${publisher.name},`;
  const footer =
    "\n\nYou are receiving this because you publish APIs on ZentrixPay. " +
    "To stop these emails, set notificationsOptOut to true with PATCH /publishers/me.";
  switch (event) {
    case "unlisted":
      return {
        subject: `Your API "${api.name}" is no longer listed`,
        body:
          `${greeting}\n\nYour API "${api.name}" (${api.id}) was ${api.archivedAt ? "archived and " : ""}` +
          "removed from the public catalog. Callers can no longer discover or pay for it." +
          footer,
      };
    case "relisted":
      return {
        subject: `Your API "${api.name}" is listed again`,
        body:
          `${greeting}\n\nYour API "${api.name}" (${api.id}) is back in the public catalog ` +
          "and accepting paid calls." +
          footer,
      };
    case "ownership_lost":
      return {
        subject: `Ownership of "${api.name}" needs to be verified again`,
        body:
          `${greeting}\n\nWe could no longer confirm that you control the upstream of your API ` +
          `"${api.name}" (${api.id}), so it has been unlisted. Serve the verification line again ` +
          `and call POST /apis/${api.id}/verify-ownership to list it again.` +
          footer,
      };
  }
}

/**
 * Email the provider about any listing change between `before` and `after`.
 * Respects the provider's opt-out and never throws: a mail failure is logged
 * and must not fail the request that changed the listing.
 */
export async function notifyListingChange(
  publisher: NotifiablePublisher,
  before: ListingState,
  after: ListingState,
): Promise<ListingEvent[]> {
  if (publisher.notificationsOptOut) return [];
  const events = listingEvents(before, after);
  for (const event of events) {
    const { subject, body } = listingEmail(event, publisher, after);
    try {
      await sendProviderNotification(publisher.email, subject, body);
    } catch (err) {
      logger.warn(
        {
          err,
          event: "provider_notification_failed",
          kind: event,
          apiId: after.id,
          publisherId: publisher.id,
        },
        "failed to send provider notification",
      );
    }
  }
  return events;
}
