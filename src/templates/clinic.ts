import type { Field, Page, Table } from "@/schema/blueprint";
import { block, date, email, link, longText, money, num, optId, page, status, text, check } from "./kit";

/**
 * The Chiro & health clinics module (tailorwaves/chiro), learned from the first clinic on Tailor
 * Waves: practitioners with their type, title and bio for the website, patients with their
 * insurance, the clinic's fee schedule, packages of visits, and time off and clinic closures that
 * online booking respects. It sits beside Jane App or Juvonno and never needs clinical notes.
 */

export const PRACTITIONER_TYPES = ["Chiropractor", "Massage therapist", "Physiotherapist", "Acupuncturist", "Naturopathic doctor", "Kinesiologist"];
const INSURERS = ["MSP only", "Pacific Blue Cross", "Sun Life", "Manulife", "Canada Life", "Green Shield", "Other plan", "None"];
const VISIT_TYPES = ["New patient", "Follow-up", "ICBC claim", "WorkSafeBC claim"];

const field = (t: Table, id: string) => t.fields.find((f) => f.id === id);
const relabel = (f: Field | undefined, label: string) => {
  if (f) f.label = label;
};

/** Turns the appointments template's tables and pages into a clinic's. Changes them in place. */
export function asClinic(tables: Table[], pages: Page[]): void {
  const byId = (id: string) => tables.find((t) => t.id === id)!;
  const team = byId("tbl_team");
  const clients = byId("tbl_clients");
  const bookings = byId("tbl_bookings");

  team.label = "Practitioners";
  team.fields.push(
    email("fld_email"),
    status("fld_type", "Practitioner type", PRACTITIONER_TYPES.map((l) => [l]), "choice"),
    text("fld_title", "Title (e.g. Dr. or RMT)"),
    longText("fld_bio", "Bio"),
    check("fld_on_website", "Show on website"),
  );

  clients.label = "Patients";
  relabel(field(clients, "fld_fav_tech"), "Usual practitioner");
  // Front desk notes only: clinical notes stay in Jane or Juvonno.
  relabel(field(clients, "fld_notes"), "Front desk notes");
  relabel(field(clients, "fld_whatsapp"), "Mobile");
  clients.fields = clients.fields.filter((f) => f.id !== "fld_vip");
  clients.fields.push(date("fld_date_of_birth", "Date of birth"), status("fld_insurance_provider", "Insurance provider", INSURERS.map((l) => [l]), "choice"));

  bookings.label = "Appointments";
  relabel(field(bookings, "fld_client"), "Patient");
  bookings.fields.push(status("fld_visit_type", "Visit type", VISIT_TYPES.map((l) => [l]), "choice"), link("fld_package", "Package", "tbl_packages"));

  const rooms = tables.find((t) => t.id === "tbl_stations");
  if (rooms) {
    rooms.label = "Treatment rooms";
    relabel(field(bookings, "fld_station"), "Room");
  }

  tables.push(
    {
      id: "tbl_fees",
      label: "Fees",
      primaryField: "fld_fee_name",
      fields: [
        text("fld_fee_name", "Fee", true),
        link("fld_fee_practitioner", "Practitioners", "tbl_team", { multiple: true }),
        status("fld_fee_type", "Practitioner type", PRACTITIONER_TYPES.map((l) => [l]), "choice"),
        text("fld_fee_length", "Length"),
        money("fld_fee_price", "Price"),
        money("fld_fee_msp_price", "With MSP"),
        text("fld_fee_group", "Group"),
        num("fld_fee_order", "Order"),
      ],
    },
    {
      id: "tbl_packages",
      label: "Packages",
      primaryField: "fld_pk_name",
      fields: [
        text("fld_pk_name", "Package", true),
        link("fld_pk_patient", "Patient", "tbl_clients", { required: true }),
        num("fld_pk_visits", "Visits bought"),
        { id: "fld_pk_used", label: "Visits used", type: "rollup", from: "tbl_bookings", via: "fld_package", field: "fld_start", agg: "count", where: [{ field: "fld_status", op: "eq", value: optId("Done") }] },
        { id: "fld_pk_left", label: "Visits left", type: "formula", expression: "fld_pk_visits - fld_pk_used", format: "number" },
        money("fld_pk_price", "Price"),
        date("fld_pk_paid", "Paid on"),
        date("fld_pk_expires", "Expires"),
      ],
    },
    {
      id: "tbl_time_off",
      label: "Time off & closures",
      primaryField: "fld_off_what",
      fields: [
        text("fld_off_what", "What", true),
        link("fld_off_who", "Who (empty: the whole clinic)", "tbl_team"),
        date("fld_off_start", "From", true),
        date("fld_off_end", "Until (last day)"),
      ],
    },
  );

  for (const p of pages) {
    if (p.id === "pg_bookings") p.label = "Appointments";
    if (p.id === "pg_clients") {
      p.label = "Patients";
      for (const b of p.layout.blocks) if (b.id === "blk_clients") b.options = { ...b.options, title: "All patients" };
    }
    if (p.id === "pg_services") for (const b of p.layout.blocks) if (b.id === "blk_team") b.options = { ...b.options, title: "Practitioners" };
    if (p.id === "pg_team") {
      p.label = "Practitioners";
      for (const b of p.layout.blocks)
        if (b.id === "blk_team_all") b.options = { ...b.options, title: "Practitioners", columns: ["fld_name", "fld_title", "fld_type", "fld_hours", "fld_online", "fld_on_website"] };
    }
    if (p.id === "pg_calendar") {
      for (const b of p.layout.blocks) if (b.id === "blk_week") b.w = 8;
      p.layout.blocks.push(
        block("blk_time_off", "table", [8, 0, 4, 8], { table: "tbl_time_off", sort: [{ field: "fld_off_start", dir: "desc" }] }, { title: "Time off & closures", columns: ["fld_off_what", "fld_off_who", "fld_off_start", "fld_off_end"] }),
      );
    }
  }
  pages.push(
    page("pg_fees", "Fees", "payments", 8, [
      block("blk_fees", "table", [0, 0, 12, 8], { table: "tbl_fees", sort: [{ field: "fld_fee_order", dir: "asc" }] }, { title: "Fee schedule", columns: ["fld_fee_name", "fld_fee_type", "fld_fee_length", "fld_fee_price", "fld_fee_msp_price", "fld_fee_practitioner"] }),
    ]),
    page("pg_packages", "Packages", "documents", 9, [
      block("blk_pk_left", "number", [0, 0, 4, 1], { table: "tbl_packages", agg: "sum", field: "fld_pk_left" }, { title: "Visits still to use" }),
      block("blk_packages", "table", [0, 1, 12, 7], { table: "tbl_packages", sort: [{ field: "_created_at", dir: "desc" }] }, { title: "Packages", columns: ["fld_pk_name", "fld_pk_patient", "fld_pk_visits", "fld_pk_used", "fld_pk_left", "fld_pk_expires"] }),
    ]),
  );
}

/** Where online booking finds time off and clinic closures. */
export const CLINIC_TIME_OFF = { table: "tbl_time_off", who: "fld_off_who", start: "fld_off_start", end: "fld_off_end" };
