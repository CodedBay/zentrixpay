import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../db/client.js", () => ({ db: {} }));
vi.mock("../config.js", () => ({ config: { SMTP_HOST: undefined } }));

import {
  listingEvents,
  notifyListingChange,
  setMailTransport,
  type MailTransport,
} from "./publisherService.js";

function fakeTransport() {
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  const transport: MailTransport = {
    async sendMail(message) {
      sent.push(message);
    },
  };
  return { sent, transport };
}

const publisher = {
  id: "pub-1",
  name: "Alice",
  email: "alice@example.com",
  notificationsOptOut: false,
};

const verifiedAt = new Date("2026-01-01T00:00:00Z");
const listedApi = { id: "api-1", name: "Weather", listed: true, ownershipVerifiedAt: verifiedAt };
const unlistedApi = { ...listedApi, listed: false };

afterEach(() => setMailTransport(null));

describe("listingEvents", () => {
  it("detects unlist, relist and ownership loss", () => {
    expect(listingEvents(listedApi, unlistedApi)).toEqual(["unlisted"]);
    expect(listingEvents(unlistedApi, listedApi)).toEqual(["relisted"]);
    expect(
      listingEvents(listedApi, { ...listedApi, listed: false, ownershipVerifiedAt: null }),
    ).toEqual(["ownership_lost"]);
    expect(listingEvents(listedApi, { ...listedApi, name: "Renamed" })).toEqual([]);
  });
});

describe("notifyListingChange", () => {
  it("emails the provider when an API is unlisted", async () => {
    const { sent, transport } = fakeTransport();
    setMailTransport(transport);

    await notifyListingChange(publisher, listedApi, unlistedApi);

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("alice@example.com");
    expect(sent[0].subject).toContain("no longer listed");
    expect(sent[0].text).toContain("api-1");
  });

  it("emails the provider when an API is archived", async () => {
    const { sent, transport } = fakeTransport();
    setMailTransport(transport);

    await notifyListingChange(publisher, listedApi, { ...unlistedApi, archivedAt: new Date() });

    expect(sent[0].text).toContain("archived");
  });

  it("emails the provider when an API is relisted", async () => {
    const { sent, transport } = fakeTransport();
    setMailTransport(transport);

    await notifyListingChange(publisher, unlistedApi, listedApi);

    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toContain("listed again");
  });

  it("emails the provider when ownership is lost", async () => {
    const { sent, transport } = fakeTransport();
    setMailTransport(transport);

    await notifyListingChange(publisher, listedApi, {
      ...listedApi,
      listed: false,
      ownershipVerifiedAt: null,
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toContain("verified again");
    expect(sent[0].text).toContain("/apis/api-1/verify-ownership");
  });

  it("sends nothing to a provider who opted out", async () => {
    const { sent, transport } = fakeTransport();
    setMailTransport(transport);

    const events = await notifyListingChange(
      { ...publisher, notificationsOptOut: true },
      listedApi,
      unlistedApi,
    );

    expect(events).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it("sends nothing when the listing did not change", async () => {
    const { sent, transport } = fakeTransport();
    setMailTransport(transport);

    await notifyListingChange(publisher, listedApi, listedApi);

    expect(sent).toHaveLength(0);
  });

  it("does not throw when the transport fails", async () => {
    setMailTransport({
      sendMail: () => Promise.reject(new Error("smtp down")),
    });

    await expect(notifyListingChange(publisher, listedApi, unlistedApi)).resolves.toEqual([
      "unlisted",
    ]);
  });
});
