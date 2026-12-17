import { describe, expect, it } from "vitest";
import { websiteAnswers } from "./websiteAnswers";
import { hours } from "@/templates/types";
import { templateById } from "@/templates";

describe("websiteAnswers", () => {
  const q = templateById("appointments")!.questions!;
  const imp = { url: "https://denman.example/", hours: { mon: [["08:00", "19:00"]] as [string, string][], sat: [["09:00", "14:00"]] as [string, string][] }, team: [{ name: "Dr. Jane Doe", role: "Chiropractor" }], services: [{ name: "Adjustment", text: "" }] };
  it("answers the hours, team and services questions from the website, so the app's hours are the site's", () => {
    const a = websiteAnswers(q, imp);
    expect(a.team).toEqual(["Dr. Jane Doe"]);
    expect(a.services).toEqual(["Adjustment"]);
    expect(hours(a, q.find((x) => x.id === "opening") as Parameters<typeof hours>[1])).toEqual(imp.hours);
  });
  it("leaves questions the website doesn't answer", () => {
    expect(websiteAnswers(q, { url: "https://x.example/" })).toEqual({});
  });
});
