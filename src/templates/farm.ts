import type { Field, Page, Table } from "@/schema/blueprint";
import { list, multi, type Question, type Seed, type Template } from "./types";
import { block, finish, page } from "./kit";

/**
 * The Farms module (tailorwaves/farm), learned from Farm Hub and the CNH test farm: fields and the
 * legal land under them, machines with hours, service and repairs, a season plan on a calendar
 * (month, week, day), the jobs done, bins and grain hauls, staff, and hiring for the season.
 * Machine and hours tables keep the ids the CNH FieldOps sync looks for (integrations/cnhFieldOps).
 */

const crops: Question & { kind: "list" } = {
  id: "crops",
  kind: "list",
  label: "What do you grow?",
  placeholder: "e.g. Oats",
  hint: "Crops, hay or pasture. You can add more later.",
  max: 20,
  default: ["Wheat", "Canola", "Barley"],
};
const staff: Question & { kind: "list" } = {
  id: "staff",
  kind: "list",
  label: "Who works on the farm?",
  placeholder: "A name",
  hint: "Just you is fine. Add seasonal help later.",
  max: 30,
  default: ["Me"],
};
const extras: Question & { kind: "multi" } = {
  id: "extras",
  kind: "multi",
  label: "What should it handle?",
  options: [
    { id: "grain", label: "Bins & grain hauls", hint: "What's in each bin, hauls to bins and the elevator" },
    { id: "repairs", label: "Repairs & parts", hint: "What broke, what's down, parts and their cost" },
    { id: "hiring", label: "Hiring for the season", hint: "Job openings with housing and pay, and the people who apply" },
  ],
  default: ["grain", "repairs"],
};

/** Pounds per bushel (Canadian Grain Commission standard weights), for the crops people name most. */
const LB: Record<string, number> = { wheat: 60, durum: 60, canola: 50, barley: 48, oats: 34, flax: 56, peas: 60, lentils: 60, soybeans: 60, corn: 56, rye: 56, mustard: 50, canaryseed: 50, chickpeas: 60, "faba beans": 60 };

const opt = (id: string, label: string, color?: string) => ({ id, label, ...(color ? { color } : {}) });

const JOB_TYPES = [
  opt("opt_op_seeding", "Seeding", "#2F7D4F"),
  opt("opt_op_spraying", "Spraying", "#2B6CB0"),
  opt("opt_op_fertilizer", "Fertilizer", "#8A6A1F"),
  opt("opt_op_harvest", "Harvest", "#B7791F"),
  opt("opt_op_tillage", "Tillage", "#7B5B45"),
  opt("opt_op_haul", "Haul grain", "#2C7A7B"),
  opt("opt_op_repair", "Repair", "#B8433A"),
  opt("opt_op_other", "Other", "#6B7280"),
];
const FIELD_JOBS = JOB_TYPES.filter((o) => o.id !== "opt_op_haul" && o.id !== "opt_op_repair");

/** A machine is out of order while one of its repairs is still down or waiting on parts. */
/** "Add" under Jobs done asks for field work only; hauls and repairs have their own lists and forms. */
const FIELD_FORM = ["fld_op_type", "fld_op_field", "fld_op_start", "fld_op_end", "fld_op_year", "fld_op_who", "fld_op_machine", "fld_op_crop", "fld_op_variety", "fld_op_acres", "fld_op_bu", "fld_op_moist", "fld_op_notes"];
const REPAIR_ROLLUPS: Field[] = [
  { id: "fld_eq_down", type: "rollup", from: "tbl_ops", via: "fld_op_machine", field: "fld_op_rstatus", agg: "count", label: "Still down", where: [{ field: "fld_op_type", op: "eq", value: "opt_op_repair" }, { field: "fld_op_rstatus", op: "eq", value: "opt_rs_down" }] },
  { id: "fld_eq_parts", type: "rollup", from: "tbl_ops", via: "fld_op_machine", field: "fld_op_rstatus", agg: "count", label: "Waiting on parts", where: [{ field: "fld_op_type", op: "eq", value: "opt_op_repair" }, { field: "fld_op_rstatus", op: "eq", value: "opt_rs_parts" }] },
];

export const farm: Template = {
  id: "farm",
  label: "Run a farm",
  description: "Grain and mixed farms: fields and land, machines with hours and repairs, the season plan on a calendar, bins and hauls, staff and hiring.",
  businessType: "farm",
  questions: [crops, staff, extras],
  build(business, answers) {
    const want = new Set(multi(answers, extras));
    const tables: Table[] = [
      {
        id: "tbl_fields",
        label: "Fields",
        primaryField: "fld_fl_name",
        fields: [
          { id: "fld_fl_name", type: "text", label: "Field name", required: true },
          { id: "fld_fl_crop", type: "link", to: "tbl_crops", label: "Crop this year" },
          {
            id: "fld_fl_status",
            type: "status",
            label: "Stage",
            options: [opt("opt_fallow", "Fallow", "#9ca3af"), opt("opt_planted", "Planted", "#3b82f6"), opt("opt_growing", "Growing", "#f59e0b"), opt("opt_ready", "Ready to harvest", "#14b8a6"), opt("opt_harvested", "Harvested", "#16a34a")],
          },
          { id: "fld_fl_acres", type: "number", min: 0, label: "Farmable acres", description: "Leave empty to use all the land. Fill in when sloughs or creeks take acres away" },
          { id: "fld_fl_farm", type: "link", to: "tbl_farms", label: "Farm" },
          { id: "fld_fl_notes", type: "long_text", label: "Notes" },
          { id: "fld_fl_quarters", type: "rollup", from: "tbl_quarters", via: "fld_qt_field", field: "fld_qt_legal", agg: "count", label: "Quarters" },
          { id: "fld_fl_land", type: "rollup", from: "tbl_quarters", via: "fld_qt_field", field: "fld_qt_acres", agg: "sum", format: "number", label: "Acres of land" },
          { id: "fld_fl_use", type: "formula", format: "number", label: "Acres", expression: "round(if(fld_fl_acres > 0, fld_fl_acres, fld_fl_land), 1)" },
          { id: "fld_fl_last", type: "rollup", from: "tbl_ops", via: "fld_op_field", field: "fld_op_start", agg: "max", label: "Last job" },
        ],
      },
      {
        id: "tbl_quarters",
        label: "Land",
        primaryField: "fld_qt_legal",
        openIn: "modal",
        fields: [
          { id: "fld_qt_legal", type: "text", label: "Legal land", required: true, description: "Like NE-12-34-5-W4" },
          { id: "fld_qt_field", type: "link", to: "tbl_fields", label: "Field", required: true },
          { id: "fld_qt_acres", type: "number", min: 0, label: "Acres" },
          { id: "fld_qt_owned", type: "choice", label: "Owned or rented", options: [opt("opt_qt_owned", "Owned"), opt("opt_qt_rented", "Rented"), opt("opt_qt_share", "Crop share")] },
          { id: "fld_qt_landlord", type: "text", label: "Landlord" },
          { id: "fld_qt_rent", type: "money", label: "Rent per year" },
        ],
      },
      {
        id: "tbl_crops",
        label: "Crops",
        primaryField: "fld_cr_name",
        openIn: "modal",
        fields: [
          { id: "fld_cr_name", type: "text", label: "Crop", unique: true, required: true },
          { id: "fld_cr_lb", type: "number", min: 0, label: "Pounds per bushel" },
          { id: "fld_cr_sort", type: "number", label: "Order" },
        ],
      },
      {
        id: "tbl_farms",
        label: "Farms",
        primaryField: "fld_fm_name",
        openIn: "modal",
        fields: [
          { id: "fld_fm_name", type: "text", label: "Farm", unique: true, required: true },
          { id: "fld_fm_notes", type: "long_text", label: "Notes" },
        ],
      },
      {
        id: "tbl_staff",
        label: "Staff",
        primaryField: "fld_st_name",
        fields: [
          { id: "fld_st_name", type: "text", label: "Name", unique: true, required: true },
          { id: "fld_st_role", type: "text", label: "What they do" },
          { id: "fld_st_phone", type: "phone", label: "Phone" },
          { id: "fld_st_left", type: "checkbox", label: "No longer works here" },
          { id: "fld_st_notes", type: "long_text", label: "Notes" },
          { id: "fld_st_jobs", type: "rollup", from: "tbl_ops", via: "fld_op_who", field: "fld_op_type", agg: "count", label: "Jobs" },
          { id: "fld_st_last", type: "rollup", from: "tbl_ops", via: "fld_op_who", field: "fld_op_start", agg: "max", label: "Last job" },
        ],
      },
      {
        id: "tbl_equipment",
        label: "Machines",
        primaryField: "fld_eq_name",
        fields: [
          { id: "fld_eq_name", type: "text", label: "Machine", required: true },
          {
            id: "fld_eq_type",
            type: "choice",
            label: "Type",
            options: [
              opt("opt_tractor", "Tractor"), opt("opt_combine", "Combine"), opt("opt_eq_sprayer", "Sprayer"), opt("opt_eq_swather", "Swather"), opt("opt_eq_airdrill", "Air drill"),
              opt("opt_eq_seeder", "Seeder"), opt("opt_eq_header", "Header"), opt("opt_eq_cart", "Grain cart"), opt("opt_truck", "Truck"), opt("opt_eq_auger", "Auger"),
              opt("opt_eq_tillage", "Tillage"), opt("opt_eq_loader", "Loader"), opt("opt_eq_atv", "ATV"), opt("opt_implement", "Implement"), opt("opt_eq_other", "Other"),
            ],
          },
          {
            id: "fld_eq_status",
            type: "status",
            label: "Condition",
            description: "Follows the repairs and the next service date",
            options: [opt("opt_eq_ok", "Working", "#2F7D4F"), opt("opt_eq_service", "Needs service", "#B7791F"), opt("opt_eq_down", "Out of order", "#C0392B")],
            derive: {
              rules: [
                ...(want.has("repairs")
                  ? [
                      { when: [{ field: "fld_eq_down", op: "gt" as const, value: 0 }], option: "opt_eq_down" },
                      { when: [{ field: "fld_eq_parts", op: "gt" as const, value: 0 }], option: "opt_eq_down" },
                    ]
                  : []),
                { when: [{ field: "fld_eq_next", op: "not_empty" }, { field: "fld_eq_next", op: "lte", value: "@today" }], option: "opt_eq_service" },
              ],
              otherwise: "opt_eq_ok",
            },
          },
          { id: "fld_eq_next", type: "date", label: "Next service" },
          { id: "fld_eq_make", type: "text", label: "Make" },
          { id: "fld_eq_model", type: "text", label: "Model" },
          { id: "fld_eq_year", type: "number", min: 1900, max: 2100, label: "Model year" },
          { id: "fld_eq_serial", type: "text", label: "Serial number" },
          { id: "fld_eq_meter", type: "choice", label: "Hour meter", options: [opt("opt_mt_engine", "Engine hours"), opt("opt_mt_sep", "Separator hours"), opt("opt_mt_none", "No meter")] },
          { id: "fld_eq_own", type: "choice", label: "Still on the farm?", options: [opt("opt_ow_active", "Yes, in use", "#2F7D4F"), opt("opt_ow_sold", "Sold", "#6B7280"), opt("opt_ow_retired", "Retired", "#6B7280")] },
          { id: "fld_eq_bought", type: "number", min: 1900, max: 2100, label: "Bought in" },
          { id: "fld_eq_price", type: "money", label: "Purchase price" },
          { id: "fld_eq_dealer", type: "text", label: "Dealer" },
          { id: "fld_eq_photo", type: "file", label: "Photo", multiple: true },
          { id: "fld_eq_notes", type: "long_text", label: "Notes" },
          { id: "fld_eq_hours", type: "rollup", from: "tbl_hours", via: "fld_hr_machine", field: "fld_hr_hours", agg: "latest", sortBy: "fld_hr_date", format: "number", label: "Hours now" },
          { id: "fld_eq_read", type: "rollup", from: "tbl_hours", via: "fld_hr_machine", field: "fld_hr_date", agg: "max", label: "Hours read on" },
          ...(want.has("repairs") ? REPAIR_ROLLUPS : []),
        ],
      },
      {
        id: "tbl_hours",
        label: "Meter readings",
        primaryField: "fld_hr_machine",
        openIn: "modal",
        fields: [
          { id: "fld_hr_machine", type: "link", to: "tbl_equipment", label: "Machine", required: true },
          { id: "fld_hr_date", type: "date", label: "Read on", required: true },
          { id: "fld_hr_hours", type: "number", min: 0, label: "Hours", required: true },
        ],
      },
      {
        id: "tbl_plan",
        label: "Planned jobs",
        primaryField: "fld_pl_type",
        fields: [
          { id: "fld_pl_type", type: "choice", label: "Job", required: true, options: FIELD_JOBS },
          { id: "fld_pl_field", type: "link", to: "tbl_fields", label: "Field" },
          { id: "fld_pl_start", type: "date", label: "Planned for", required: true },
          { id: "fld_pl_end", type: "date", label: "Until" },
          { id: "fld_pl_who", type: "link", to: "tbl_staff", label: "Who" },
          { id: "fld_pl_machine", type: "link", to: "tbl_equipment", label: "Machine" },
          { id: "fld_pl_crop", type: "link", to: "tbl_crops", label: "Crop" },
          { id: "fld_pl_status", type: "status", label: "Status", options: [opt("opt_pl_planned", "Planned", "#2B6CB0"), opt("opt_pl_done", "Done", "#2F7D4F"), opt("opt_pl_skipped", "Skipped", "#6B7280")] },
          { id: "fld_pl_notes", type: "long_text", label: "Notes" },
        ],
      },
      {
        id: "tbl_ops",
        label: "Farm jobs",
        primaryField: "fld_op_type",
        fields: [
          { id: "fld_op_type", type: "choice", label: "Job", required: true, options: JOB_TYPES },
          { id: "fld_op_field", type: "link", to: "tbl_fields", label: "Field" },
          { id: "fld_op_start", type: "date", label: "Started", required: true },
          { id: "fld_op_end", type: "date", label: "Finished" },
          { id: "fld_op_year", type: "number", min: 1950, max: 2100, label: "Crop year" },
          { id: "fld_op_who", type: "link", to: "tbl_staff", label: "Who" },
          { id: "fld_op_machine", type: "link", to: "tbl_equipment", label: "Machine" },
          { id: "fld_op_crop", type: "link", to: "tbl_crops", label: "Crop" },
          { id: "fld_op_variety", type: "text", label: "Variety" },
          { id: "fld_op_acres", type: "number", min: 0, label: "Acres covered" },
          { id: "fld_op_bu", type: "number", min: 0, label: "Harvested (bu)" },
          { id: "fld_op_moist", type: "number", min: 0, max: 60, label: "Moisture %" },
          { id: "fld_op_yield", type: "formula", format: "number", label: "Bushels per acre", expression: "if(fld_op_acres > 0, round(fld_op_bu / fld_op_acres, 1), 0)" },
          { id: "fld_op_notes", type: "long_text", label: "Notes" },
        ],
      },
    ];
    const ops = tables.find((t) => t.id === "tbl_ops")!;

    if (want.has("repairs")) {
      ops.fields.push(
        { id: "fld_op_broke", type: "text", label: "What broke" },
        { id: "fld_op_where", type: "choice", label: "Where", options: [opt("opt_wh_field", "In the field"), opt("opt_wh_yard", "In a yard"), opt("opt_wh_shop", "In the shop"), opt("opt_wh_dealer", "At the dealer")] },
        { id: "fld_op_rstatus", type: "choice", label: "Repair status", options: [opt("opt_rs_fixed", "Fixed, back to work", "#2F7D4F"), opt("opt_rs_down", "Still down", "#C0392B"), opt("opt_rs_parts", "Waiting on parts", "#B7791F")] },
        { id: "fld_op_fixed", type: "date", label: "Fixed on" },
        { id: "fld_op_meter", type: "number", min: 0, label: "Hours on the meter" },
        { id: "fld_op_downh", type: "number", min: 0, label: "Hours down" },
        { id: "fld_op_cost", type: "rollup", from: "tbl_parts", via: "fld_pa_job", field: "fld_pa_total", agg: "sum", format: "money", label: "Parts cost" },
      );
      tables.push({
        id: "tbl_parts",
        label: "Repair parts",
        primaryField: "fld_pa_name",
        openIn: "modal",
        fields: [
          { id: "fld_pa_name", type: "text", label: "Part", required: true },
          { id: "fld_pa_job", type: "link", to: "tbl_ops", label: "Repair", required: true },
          { id: "fld_pa_number", type: "text", label: "Part number" },
          { id: "fld_pa_qty", type: "number", min: 0, label: "Quantity" },
          { id: "fld_pa_cost", type: "money", label: "Cost each" },
          { id: "fld_pa_total", type: "formula", format: "money", label: "Total", expression: "round(fld_pa_qty * fld_pa_cost, 2)" },
        ],
      });
    }

    if (want.has("grain")) {
      ops.fields.push(
        { id: "fld_op_from_bin", type: "link", to: "tbl_bins", label: "From bin" },
        { id: "fld_op_to_bin", type: "link", to: "tbl_bins", label: "To bin" },
        { id: "fld_op_elevator", type: "text", label: "To elevator or buyer" },
        { id: "fld_op_haul_bu", type: "number", min: 0, label: "Bushels hauled" },
        { id: "fld_op_loads", type: "number", min: 0, label: "Loads" },
        { id: "fld_op_ticket", type: "text", label: "Ticket" },
      );
      const haul = (via: string): Field => ({ id: via === "fld_op_to_bin" ? "fld_bn_in" : "fld_bn_out", type: "rollup", from: "tbl_ops", via, field: "fld_op_haul_bu", agg: "sum", format: "number", label: via === "fld_op_to_bin" ? "Hauled in" : "Hauled out", where: [{ field: "fld_op_type", op: "eq", value: "opt_op_haul" }] });
      tables.push({
        id: "tbl_bins",
        label: "Bins",
        primaryField: "fld_bn_name",
        fields: [
          { id: "fld_bn_name", type: "text", label: "Bin", required: true },
          { id: "fld_bn_yard", type: "text", label: "Yard" },
          { id: "fld_bn_capacity", type: "number", min: 0, label: "Holds (bu)" },
          { id: "fld_bn_crop", type: "link", to: "tbl_crops", label: "Crop in it" },
          { id: "fld_bn_start", type: "number", min: 0, label: "Bushels at the start", description: "What was in it before you started logging hauls" },
          { id: "fld_bn_aeration", type: "checkbox", label: "Aeration" },
          haul("fld_op_to_bin"),
          haul("fld_op_from_bin"),
          { id: "fld_bn_now", type: "formula", format: "number", label: "Bushels now", expression: "round(max(fld_bn_start + fld_bn_in - fld_bn_out, 0), 1)" },
          { id: "fld_bn_full", type: "formula", format: "percent", label: "Full", expression: "if(fld_bn_capacity > 0, round(fld_bn_now / fld_bn_capacity * 100, 0), 0)" },
        ],
      });
    }

    if (want.has("hiring")) {
      tables.push(
        {
          id: "tbl_openings",
          label: "Job openings",
          primaryField: "fld_jo_role",
          fields: [
            { id: "fld_jo_role", type: "text", label: "Role", required: true },
            { id: "fld_jo_when", type: "text", label: "When", description: "Like April to November, or harvest only" },
            { id: "fld_jo_pay", type: "text", label: "Pay" },
            { id: "fld_jo_housing", type: "checkbox", label: "Housing provided" },
            { id: "fld_jo_licence", type: "text", label: "Licence needed", description: "Like Class 1 for the grain truck" },
            { id: "fld_jo_about", type: "long_text", label: "About the job" },
            { id: "fld_jo_open", type: "checkbox", label: "Open (show on website)" },
            { id: "fld_jo_applied", type: "rollup", from: "tbl_applicants", via: "fld_ap_role", field: "fld_ap_name", agg: "count", label: "Applied" },
          ],
        },
        {
          id: "tbl_applicants",
          label: "Applicants",
          primaryField: "fld_ap_name",
          fields: [
            { id: "fld_ap_name", type: "text", label: "Name", required: true },
            { id: "fld_ap_role", type: "link", to: "tbl_openings", label: "For" },
            { id: "fld_ap_phone", type: "phone", label: "Phone" },
            { id: "fld_ap_email", type: "email", label: "Email" },
            { id: "fld_ap_status", type: "status", label: "Status", options: [opt("opt_ap_new", "New", "#2B6CB0"), opt("opt_ap_talk", "Talked", "#B7791F"), opt("opt_ap_hired", "Hired", "#2F7D4F"), opt("opt_ap_no", "Not this time", "#6B7280")] },
            { id: "fld_ap_cv", type: "file", label: "Resume" },
            { id: "fld_ap_notes", type: "long_text", label: "Notes" },
          ],
        },
      );
    }

    const pages: Page[] = [
      page("pg_today", "Today", "sun", 0, [
        block("blk_t_down", "number", [0, 0, 4, 1], { table: "tbl_equipment", agg: "count", filters: [{ field: "fld_eq_status", op: "neq", value: "opt_eq_ok" }] }, { title: "Machines needing attention" }),
        block("blk_t_week", "number", [4, 0, 4, 1], { table: "tbl_plan", agg: "count", filters: [{ field: "fld_pl_start", op: "eq", value: "@this_week" }, { field: "fld_pl_status", op: "eq", value: "opt_pl_planned" }] }, { title: "Planned this week" }),
        block("blk_t_acres", "number", [8, 0, 4, 1], { table: "tbl_fields", agg: "sum", field: "fld_fl_use" }, { title: "Acres" }),
        block("blk_t_next", "list", [0, 1, 6, 6], { table: "tbl_plan", filters: [{ field: "fld_pl_status", op: "eq", value: "opt_pl_planned" }], sort: [{ field: "fld_pl_start", dir: "asc" }] }, { title: "Up next" }),
        block("blk_t_done", "list", [6, 1, 6, 6], { table: "tbl_ops", sort: [{ field: "fld_op_start", dir: "desc" }] }, { title: "Latest jobs" }),
      ]),
      page("pg_plan", "Plan", "calendar", 1, [
        block("blk_plan", "calendar", [0, 0, 12, 9], { table: "tbl_plan", field: "fld_pl_start" }, { title: "Season plan", view: "month", endField: "fld_pl_end" }),
      ]),
      page("pg_fields", "Fields", "home", 2, [
        block("blk_fields", "table", [0, 0, 12, 6], { table: "tbl_fields", sort: [{ field: "fld_fl_name", dir: "asc" }] }, { title: "Fields", columns: ["fld_fl_name", "fld_fl_crop", "fld_fl_status", "fld_fl_use", "fld_fl_last"] }),
        block("blk_land", "table", [0, 6, 12, 4], { table: "tbl_quarters", sort: [{ field: "fld_qt_legal", dir: "asc" }] }, { title: "Land", columns: ["fld_qt_legal", "fld_qt_field", "fld_qt_acres", "fld_qt_owned", "fld_qt_landlord"] }),
      ]),
      page("pg_jobs", "Farm jobs", "tasks", 3, [
        block("blk_jobs", "table", [0, 0, 12, 8], { table: "tbl_ops", sort: [{ field: "fld_op_start", dir: "desc" }] }, { title: "Jobs done", columns: ["fld_op_type", "fld_op_field", "fld_op_start", "fld_op_machine", "fld_op_who", "fld_op_acres"], addFields: FIELD_FORM }),
      ]),
      page("pg_equipment", "Machines", "tools", 4, [
        block("blk_equipment", "table", [0, 0, 8, 7], { table: "tbl_equipment", sort: [{ field: "fld_eq_name", dir: "asc" }] }, { title: "Machines", columns: ["fld_eq_name", "fld_eq_type", "fld_eq_make", "fld_eq_model", "fld_eq_hours", "fld_eq_status", "fld_eq_next"] }),
        block("blk_hours", "table", [8, 0, 4, 7], { table: "tbl_hours", sort: [{ field: "fld_hr_date", dir: "desc" }] }, { title: "Hour meter readings", columns: ["fld_hr_machine", "fld_hr_date", "fld_hr_hours"] }),
        ...(want.has("repairs")
          ? [block("blk_repairs", "table", [0, 7, 12, 4], { table: "tbl_ops", filters: [{ field: "fld_op_type", op: "eq", value: "opt_op_repair" }], sort: [{ field: "fld_op_start", dir: "desc" }] }, { title: "Repairs", columns: ["fld_op_machine", "fld_op_broke", "fld_op_rstatus", "fld_op_start", "fld_op_cost"], addDefaults: { fld_op_type: "opt_op_repair" }, emptyText: "No repairs yet.", addFields: ["fld_op_machine", "fld_op_broke", "fld_op_where", "fld_op_rstatus", "fld_op_start", "fld_op_fixed", "fld_op_who", "fld_op_meter", "fld_op_downh", "fld_op_notes"] })]
          : []),
      ]),
      ...(want.has("grain")
        ? [
            page("pg_grain", "Grain", "truck", 5, [
              block("blk_bu", "number", [0, 0, 4, 1], { table: "tbl_bins", agg: "sum", field: "fld_bn_now" }, { title: "Bushels in bins" }),
              block("blk_bins", "table", [0, 1, 12, 5], { table: "tbl_bins", sort: [{ field: "fld_bn_name", dir: "asc" }] }, { title: "Bins", columns: ["fld_bn_name", "fld_bn_yard", "fld_bn_crop", "fld_bn_now", "fld_bn_capacity", "fld_bn_full"] }),
              block("blk_hauls", "table", [0, 6, 12, 4], { table: "tbl_ops", filters: [{ field: "fld_op_type", op: "eq", value: "opt_op_haul" }], sort: [{ field: "fld_op_start", dir: "desc" }] }, { title: "Hauls", columns: ["fld_op_start", "fld_op_crop", "fld_op_from_bin", "fld_op_to_bin", "fld_op_elevator", "fld_op_haul_bu", "fld_op_ticket"], addDefaults: { fld_op_type: "opt_op_haul" }, emptyText: "No hauls yet.", addFields: ["fld_op_start", "fld_op_crop", "fld_op_from_bin", "fld_op_to_bin", "fld_op_elevator", "fld_op_haul_bu", "fld_op_loads", "fld_op_ticket", "fld_op_who", "fld_op_notes"] }),
            ]),
          ]
        : []),
      page("pg_staff", "Staff", "team", 6, [
        block("blk_staff", "table", [0, 0, 12, want.has("hiring") ? 4 : 7], { table: "tbl_staff", sort: [{ field: "fld_st_name", dir: "asc" }] }, { title: "Staff", columns: ["fld_st_name", "fld_st_role", "fld_st_phone", "fld_st_last"] }),
        ...(want.has("hiring")
          ? [
              block("blk_openings", "table", [0, 4, 12, 3], { table: "tbl_openings" }, { title: "Job openings", columns: ["fld_jo_role", "fld_jo_when", "fld_jo_pay", "fld_jo_housing", "fld_jo_open", "fld_jo_applied"] }),
              block("blk_applicants", "board", [0, 7, 12, 5], { table: "tbl_applicants", groupBy: "fld_ap_status" }, { title: "Applicants" }),
            ]
          : []),
      ]),
    ];

    const seed: Seed[] = [
      ...list(answers, crops).map((name, i) => ({ table: "tbl_crops", data: { fld_cr_name: name, fld_cr_sort: i + 1, ...(LB[name.toLowerCase()] ? { fld_cr_lb: LB[name.toLowerCase()] } : {}) } })),
      ...list(answers, staff).map((name) => ({ table: "tbl_staff", data: { fld_st_name: name } })),
      { table: "tbl_farms", data: { fld_fm_name: business.name } },
    ];

    return {
      blueprint: finish({
        version: 1,
        business: { ...business, type: "farm" },
        tables,
        pages,
        automations: [],
        connections: [],
        modules: [],
      }),
      seed,
    };
  },
};
