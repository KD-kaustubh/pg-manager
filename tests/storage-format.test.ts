import { describe, expect, it } from "vitest";
import { isPgPath } from "../lib/storage";
import { formatDate } from "../lib/format";

const PG = "11111111-1111-1111-1111-111111111111";

describe("isPgPath", () => {
  it("accepts a file stored under the PG", () => {
    expect(isPgPath(`${PG}/room/2026-11.jpg`, PG)).toBe(true);
  });
  it("rejects other PGs, climbing out and empty parts", () => {
    expect(isPgPath(`22222222-2222-2222-2222-222222222222/a.jpg`, PG)).toBe(false);
    expect(isPgPath(`${PG}/../other/a.jpg`, PG)).toBe(false);
    expect(isPgPath(`${PG}//a.jpg`, PG)).toBe(false);
    expect(isPgPath(`${PG}\a.jpg`, PG)).toBe(false);
    expect(isPgPath(`/${PG}/a.jpg`, PG)).toBe(false);
  });
});

describe("formatDate", () => {
  it("shows a payment made at 1 am in India on the Indian date, whatever the server clock", () => {
    // 2026-11-15 19:30 UTC is 16 Nov, 1:00 am in India
    expect(formatDate("2026-11-15T19:30:00Z")).toBe("16 Nov 2026");
  });
  it("keeps plain dates as they are", () => {
    expect(formatDate("2026-11-01")).toBe("1 Nov 2026");
  });
});
