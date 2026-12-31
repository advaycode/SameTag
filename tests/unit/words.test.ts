import { describe, expect, it } from "vitest";

import { bringLine, day, extraLine, halved, matching, reasonsOf, wantedLine } from "@/lib/closet/words";
import { TERMS_DATE } from "@/lib/shared/contract";
import { priceLine, tagLines } from "@/lib/tag/shape";

describe("dates", () => {
  it("does not move a day that has no time, wherever the reader is", () => {
    const was = process.env.TZ;
    try {
      for (const zone of ["America/Los_Angeles", "America/New_York", "UTC", "Asia/Tokyo"]) {
        process.env.TZ = zone;
        expect(day(TERMS_DATE, { year: true }), zone).toBe("Dec\u00a024, 2026");
      }
    } finally {
      process.env.TZ = was;
    }
  });

  it("says a moment in the reader's own time", () => {
    const at = new Date(2026, 11, 26, 18, 5).toISOString();
    expect(day(at, { time: true })).toBe("Sat, Dec\u00a026, 6:05\u00a0pm");
    expect(day(new Date(2026, 11, 26, 0, 0).toISOString(), { time: true })).toBe("Sat, Dec\u00a026, 12\u00a0am");
  });
});

describe("how many pictures match", () => {
  it("is said of one and of many", () => {
    expect(matching(7, "7 pictures")).toBe("7 of 7 pictures match");
    expect(matching(1, "7")).toBe("1 of 7 matches");
    expect(matching(0, "2")).toBe("0 of 2 match");
  });
});

describe("coats that only the tag brought in", () => {
  it("are counted, one and many, and never made up", () => {
    expect(extraLine({ smallIn: 3, extra: 0 })).toBeNull();
    expect(extraLine({ smallIn: 1, extra: 1 })).toBe("It was not on its way to a charity.");
    expect(extraLine({ smallIn: 3, extra: 1 })).toBe("1 of them was not on its way to a charity.");
    expect(extraLine({ smallIn: 3, extra: 2 })).toBe("2 of them were not on their way to a charity.");
  });
});

describe("why coats have no picture", () => {
  const coat = (no: string | null, message: string | null) => ({ no, title: "Navy peacoat", message });

  it("is said once for all the coats it happened to", () => {
    expect(reasonsOf([coat("24", null), coat("25", "Not now."), coat("26", "Another photo."), coat("27", "Not now."), coat("28", "Not now.")])).toEqual([
      { coats: "25, 27 and 28", why: "Not now." },
      { coats: "26", why: "Another photo." },
    ]);
    expect(reasonsOf([coat("24", null)])).toEqual([]);
  });

  it("does not turn into a list of numbers when it is a long rail", () => {
    expect(reasonsOf(Array.from({ length: 40 }, (_, i) => coat(String(i + 1), "Not now.")))).toEqual([{ coats: "40 coats", why: "Not now." }]);
    expect(reasonsOf([coat(null, "Not now.")])).toEqual([{ coats: "Navy peacoat", why: "Not now." }]);
  });
});

describe("the name of a coat", () => {
  it.each([
    ["Parka", 5],
    ["Olive parka", 5],
    ["Camel wool overcoat", 10],
    ["Green and navy check coat", 14],
    ["Denim jacket with sherpa collar", 17],
    ["", 0],
  ])("%s, in two lines: the longer one has %i letters", (title, letters) => {
    expect(halved(title)).toBe(letters);
  });
});

describe("which small coat would help", () => {
  const [size, other] = [{ from: 62, to: 68 }, { from: 70, to: 76 }];

  it("is the one on their half, and none is fine too", () => {
    expect(bringLine({ printed: size, ask: size }, "cm")).toBe("Bring a small coat if you have one: sleeve 62 to 68\u00a0cm. If not, come anyway.");
    expect(bringLine({ printed: null, ask: size }, "cm")).toBe("Bring a small coat if you have one: sleeve 62 to 68\u00a0cm. If not, come anyway.");
  });

  it("is another one when somebody was quicker", () => {
    expect(bringLine({ printed: size, ask: other }, "cm")).toBe("The size on your half is here already. Still missing: sleeve 70 to 76\u00a0cm. If you have none, come anyway.");
    expect(bringLine({ printed: size, ask: null }, "cm")).toBe("The size on your half is here already. Just come.");
  });

  it("is nothing when nothing was asked", () => {
    expect(bringLine({ printed: null, ask: null }, "cm")).toBe("");
  });

  it("with the tag right there, says what it is for instead of its size", () => {
    for (const printed of [size, null]) {
      expect(wantedLine({ printed, ask: size }, "cm", false)).toBe("There is no coat here yet for a kid this size. If you have none, come anyway.");
      // Nobody waits in the practice closet, and it does not say so.
      expect(wantedLine({ printed, ask: size }, "cm", true)).toBe("In a real closet, a kid this size is waiting for a coat. If you have none, come anyway.");
    }
    // What the tag says is not true any more. Then the size is what matters.
    for (const practice of [true, false]) {
      expect(wantedLine({ printed: size, ask: other }, "cm", practice)).toBe(bringLine({ printed: size, ask: other }, "cm"));
      expect(wantedLine({ printed: size, ask: null }, "cm", practice)).toBe(bringLine({ printed: size, ask: null }, "cm"));
    }
  });
});

describe("what a tag says", () => {
  it("is free, and asks for a smaller coat if there is one", () => {
    expect(tagLines({ from: 62, to: 68 })).toEqual(["This coat is free.", "Bring a small one", "if you have one:", "sleeve 62 to 68 cm."]);
    expect(priceLine({ from: 62, to: 68 })).toBe("Free. Bring a small one for a kid, if you have one.");
  });

  it("asks for nothing when nothing is missing", () => {
    expect(tagLines(null)).toEqual(["This one is free.", "Just take it."]);
    expect(priceLine(null)).toBe("Free. Just take it.");
  });
});
