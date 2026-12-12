import { describe, expect, it } from "vitest";
import { looksLikeLimit } from "./missingFeature";

describe("looksLikeLimit", () => {
  it("catches replies that say something isn't possible", () => {
    for (const t of ["I can’t connect Instagram.", "That isn't supported yet.", "There's no API for that.", "Dat kan ik niet koppelen.", "Dat is helaas niet mogelijk.", "The kit doesn't support video calls."])
      expect(looksLikeLimit(t), t).toBe(true);
  });
  it("leaves ordinary replies alone", () => {
    for (const t of ["Done — I added the field.", "Here are today's bookings.", "Klaar, de pagina staat erin."]) expect(looksLikeLimit(t), t).toBe(false);
  });
});
