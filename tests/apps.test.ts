import { describe, expect, test } from "bun:test";
import { KNOWN_APPS, appFamilies, familyKey } from "../src/lib/apps";

describe("app families", () => {
  test("TikTok and TikTok Asia are one entry with both packages", () => {
    const families = appFamilies(KNOWN_APPS);
    const tiktok = families.find((family) => family.key === "tiktok");
    expect(tiktok?.label).toBe("TikTok");
    expect([...(tiktok?.packages ?? [])].sort()).toEqual([
      "com.ss.android.ugc.trill",
      "com.zhiliaoapp.musically",
    ]);
  });

  test("no app appears twice", () => {
    const keys = appFamilies(KNOWN_APPS).map((family) => family.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("different apps keep their own entry", () => {
    const families = appFamilies(KNOWN_APPS);
    expect(families.some((family) => family.key === "youtube")).toBe(true);
    expect(families.some((family) => family.key === "douyin")).toBe(true);
  });

  test("an unknown package is its own family", () => {
    expect(familyKey("com.example.app")).toBe("com.example.app");
    const families = appFamilies([{ pkg: "com.example.app", label: "Example (beta)" }]);
    expect(families).toEqual([{ key: "com.example.app", label: "Example", packages: ["com.example.app"] }]);
  });
});
