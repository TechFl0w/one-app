import { describe, expect, it } from "vitest";
import { columnKey, inBoardOrder, placeAt } from "./boardOrder";

const cards = (...ids: string[]) => ids.map((id) => ({ id }));
const col: Record<string, string | null> = { a: "todo", b: "todo", c: "todo", d: "done", e: null };

describe("inBoardOrder", () => {
  it("keeps the usual order when nothing was placed", () => {
    expect(inBoardOrder(cards("a", "b", "c"), (x) => col[x.id], []).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("puts placed cards in their spots, with unplaced ones on top", () => {
    const order = inBoardOrder(cards("a", "b", "c", "d"), (x) => col[x.id], [
      { id: "a", group: "todo", position: 2 },
      { id: "b", group: "todo", position: 1 },
    ]);
    expect(order.filter((x) => col[x.id] === "todo").map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("ignores a spot from another column (the value changed elsewhere)", () => {
    const order = inBoardOrder(cards("a", "b", "c"), (x) => col[x.id], [
      { id: "a", group: "done", position: 1 },
      { id: "b", group: "todo", position: 1 },
    ]);
    expect(order.map((x) => x.id)).toEqual(["a", "c", "b"]);
  });

  it("works for the column of cards with no value", () => {
    const order = inBoardOrder(cards("e", "a"), (x) => col[x.id], [{ id: "e", group: null, position: 1 }]);
    expect(order.map((x) => x.id)).toEqual(["a", "e"]);
  });
});

describe("placeAt", () => {
  it("moves a card within its column", () => {
    expect(placeAt(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(placeAt(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(placeAt(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
  });

  it("adds a card from another column at the spot, clamped to the column", () => {
    expect(placeAt(["a", "b"], "x", 1)).toEqual(["a", "x", "b"]);
    expect(placeAt(["a", "b"], "x", 9)).toEqual(["a", "b", "x"]);
    expect(placeAt([], "x", -2)).toEqual(["x"]);
  });
});

describe("columnKey", () => {
  it("treats empty values as no column", () => {
    expect(columnKey("")).toBeNull();
    expect(columnKey(undefined)).toBeNull();
    expect(columnKey("todo")).toBe("todo");
  });
});
