import { describe, expect, it } from "vitest";
import { importBusinessDetails, importedServiceRows, priceNumber, type SiteImport } from "./siteImport";
import { templateById } from "@/templates";

const imp: SiteImport = {
  url: "https://beacon.example/",
  phone: "604 555 0100",
  address: "1 Main St, Langley BC",
  email: "hi@beacon.example",
  socials: ["https://www.instagram.com/beacon"],
  booking: "https://beacon.janeapp.com/",
  services: [
    { name: "Garden design", text: "Plans for your yard", price: "from $1,200" },
    { name: "Haircut", text: "Wash and cut", price: "$45" },
    { name: "Patios", text: "" },
  ],
};

describe("priceNumber", () => {
  it("reads the first amount", () => {
    expect(priceNumber("$85")).toBe(85);
    expect(priceNumber("from $1,200")).toBe(1200);
    expect(priceNumber("$80–120")).toBe(80);
    expect(priceNumber("Call for a quote")).toBeNull();
    expect(priceNumber(undefined)).toBeNull();
  });
});

describe("importBusinessDetails", () => {
  it("fills only what the business doesn't have", () => {
    const d = importBusinessDetails({ phone: "250 000 0000" }, imp);
    expect(d.phone).toBeUndefined();
    expect(d).toMatchObject({ address: imp.address, email: imp.email, website: "https://beacon.example", socials: imp.socials, bookingUrl: imp.booking });
  });
});

describe("importedServiceRows", () => {
  it("adds the website's services to the booking setup, skipping ones it has", () => {
    const bp = templateById("appointments")!.build({ name: "Studio", timezone: "UTC" }, {}).blueprint;
    const rows = importedServiceRows(bp, imp, [" haircut "]);
    expect(rows).toEqual([
      { fld_name: "Garden design", fld_minutes: 60, fld_price: 1200, fld_online: true },
      { fld_name: "Patios", fld_minutes: 60, fld_online: true },
    ]);
  });
  it("adds nothing without a booking setup (they stay on the website)", () => {
    const bp = templateById("contractor")!.build({ name: "Beacon", timezone: "UTC" }, {}).blueprint;
    expect(importedServiceRows(bp, imp, [])).toEqual([]);
  });
});
