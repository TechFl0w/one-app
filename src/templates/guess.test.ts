import { describe, expect, it } from "vitest";
import { guessName, guessTemplate } from "./guess";
import { templateById } from ".";

describe("onboarding's open question", () => {
  it.each([
    ["I run a hair salon and want online booking", "appointments", { kind: "hair" }],
    ["Small nail studio, 2 techs, need fewer no-shows", "appointments", { kind: "nails", extras: ["reminders", "deposits"] }],
    ["I'm a landscaper and need to send quotes and invoices", "contractor", { trade: "landscaping" }],
    ["Electrician — quotes, jobs and getting paid", "contractor", { trade: "electrical" }],
    ["We fix cars, 4 bays, need a workshop board", "mechanic", {}],
    ["Bike repair shop, people drop off bikes and we call when they're ready", "mechanic", {}],
    ["Phone repair shop, people drop off phones", "mechanic", {}],
    ["I rent out chairs in my salon to other stylists", "chair_rental", {}],
    ["I rent out 3 chairs to independent stylists", "chair_rental", {}],
    ["I have a hair studio where I need help with bookings and renting out 3 chairs", "appointments", { kind: "hair", extras: ["reminders", "chair_rent"] }],
    ["I make candles and sell on Etsy", "maker_shop", {}],
    ["We sell glasses and frames in a small optical shop", "glasses_shop", {}],
    ["We sell glass ornaments on Etsy", "maker_shop", {}],
    ["Software studio, we need a kanban board", "projects", {}],
    ["Physiotherapy clinic with 3 therapists", "appointments", { kind: "health" }],
    ["I'm a chiropractor. I need a website, online booking, and quotes and invoices for treatment plans.", "appointments", { kind: "health", extras: ["reminders", "documents"] }],
    ["Massage therapist, I send invoices after each visit", "appointments", { kind: "wellness", extras: ["reminders", "documents"] }],
    ["Home builder, renovations and decks", "contractor", { trade: "building" }],
  ])("%s", (text, template, answers) => {
    const g = guessTemplate(text)!;
    expect(g.templateId).toBe(template);
    expect(g.answers).toEqual(answers);
    expect(templateById(g.templateId)).toBeTruthy();
  });
  it("a clinic with chiropractors and massage therapists is a health clinic, not wellness", () => {
    expect(guessTemplate("I run a chiropractic and massage clinic with two chiropractors and an RMT")!.answers.kind).toBe("health");
    expect(guessTemplate("Acupuncture and naturopathic clinic, we also do facials")!.answers.kind).toBe("health");
    expect(guessTemplate("Day spa with massage and facials")!.answers.kind).toBe("beauty");
  });
  it("what they need help with switches it on", () => {
    expect(guessTemplate("hair salon, want online booking and fewer no-shows")!.answers).toEqual({ kind: "hair", extras: ["reminders", "deposits"] });
  });
  it("a list of projects becomes the projects", () => {
    const text = "I run a tech company that develops multiple different products at once.\n\nI have the following projects:\n- OneApp (this app)\n- Farm Hub\n- Strata Hub\n- YouTube Channell\n\nI'd like to manage all these projects from 1 place";
    expect(guessTemplate(text)).toEqual({ templateId: "projects", answers: { projects: ["OneApp", "Farm Hub", "Strata Hub", "YouTube Channell"] } });
  });
  it("nothing to go on → no guess", () => expect(guessTemplate("hello")).toBeNull());
  it("names it when it can", () => {
    expect(guessName("I run Studio Mila, a hair salon with 3 stylists")).toBe("Studio Mila");
    expect(guessName("hair salon")).toBeNull();
  });
});
