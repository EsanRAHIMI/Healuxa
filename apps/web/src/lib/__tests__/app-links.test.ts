import { afterEach, describe, expect, it } from "vitest";

import { androidAssetLinks, appleAssociation, APP_LINK_PATHS } from "../app-links";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("app link association documents", () => {
  it("are not served until the identifiers are configured", () => {
    delete process.env.APPLE_TEAM_ID;
    delete process.env.ANDROID_CERT_SHA256;
    expect(appleAssociation()).toBeNull();
    expect(androidAssetLinks()).toBeNull();
  });

  it("reject malformed identifiers instead of publishing them", () => {
    process.env.APPLE_TEAM_ID = "OWNER_TO_FILL_APPLE_TEAM_ID";
    process.env.ANDROID_CERT_SHA256 = "not-a-fingerprint";
    expect(appleAssociation()).toBeNull();
    expect(androidAssetLinks()).toBeNull();
  });

  it("cover every app path, localised and nested", () => {
    process.env.APPLE_TEAM_ID = "ABCDE12345";
    const doc = appleAssociation() as { applinks: { details: { appIDs: string[]; components: { "/": string }[] }[] } };
    const [detail] = doc.applinks.details;
    expect(detail!.appIDs).toEqual(["ABCDE12345.ae.healuxa.app"]);
    const paths = detail!.components.map((c) => c["/"]);
    for (const p of APP_LINK_PATHS) expect(paths).toEqual(expect.arrayContaining([p, `${p}/*`, `/fa${p}/*`]));
  });

  it("list each Android signing fingerprint", () => {
    const fp = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join(":");
    process.env.ANDROID_CERT_SHA256 = `${fp}, ${fp.toUpperCase()}`;
    const [statement] = androidAssetLinks() as { target: { package_name: string; sha256_cert_fingerprints: string[] } }[];
    expect(statement!.target.package_name).toBe("ae.healuxa.app");
    expect(statement!.target.sha256_cert_fingerprints).toEqual([fp.toUpperCase(), fp.toUpperCase()]);
  });
});
