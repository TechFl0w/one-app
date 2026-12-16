import type { Automation, Page, Table } from "@/schema/blueprint";
import { list, multi, type Question, type Template } from "./types";
import { automation, block, COLORS, date, email, finish, link, longText, money, num, optId, page, phone, status, text } from "./kit";

/**
 * Glasses and eyewear shops: frames on the shelf, customers, and the orders that go from
 * "lenses ordered" to "ready to pick up". Prescriptions are health information, so this template
 * keeps none: the eye exam and the prescription stay in the shop's own clinical system.
 */
const brands: Question & { kind: "list" } = {
  id: "brands",
  kind: "list",
  label: "Which frame brands do you carry?",
  placeholder: "e.g. Ray-Ban",
  hint: "A few to start with. You can add frames one by one later.",
  max: 30,
  default: ["Ray-Ban", "Oakley", "House brand"],
};
const extras: Question & { kind: "multi" } = {
  id: "extras",
  kind: "multi",
  label: "What should it handle?",
  options: [
    { id: "stock", label: "Frame stock & low-stock alerts" },
    { id: "pickup", label: "Tell customers when glasses are ready", hint: "Email when an order is ready to pick up" },
    { id: "repairs", label: "Repairs & adjustments" },
  ],
  default: ["stock", "pickup"],
};

export const glassesShop: Template = {
  id: "glasses_shop",
  label: "Glasses shop",
  description: "Frames and stock, customers, glasses orders from lenses ordered to picked up.",
  businessType: "glasses_shop",
  questions: [brands, extras],
  build(business, answers) {
    const want = new Set(multi(answers, extras));
    const brandNames = list(answers, brands);
    const tables: Table[] = [
      {
        id: "tbl_frames",
        label: "Frames",
        primaryField: "fld_name",
        fields: [
          text("fld_name", "Frame", true),
          ...(brandNames.length ? [status("fld_brand", "Brand", brandNames.map((b) => [b] as [string]), "choice")] : [text("fld_brand", "Brand")]),
          status("fld_style", "Style", [["Optical"], ["Sunglasses"], ["Kids"], ["Sport"]], "choice"),
          text("fld_colour", "Colour"),
          money("fld_price", "Price"),
          ...(want.has("stock") ? [num("fld_stock", "In stock")] : []),
        ],
      },
      { id: "tbl_customers", label: "Customers", primaryField: "fld_name", fields: [text("fld_name", "Name", true), email("fld_email"), phone("fld_phone"), longText("fld_notes", "Notes")] },
      {
        id: "tbl_orders",
        label: "Orders",
        primaryField: "fld_customer",
        fields: [
          link("fld_customer", "Customer", "tbl_customers", { required: true }),
          link("fld_frame", "Frame", "tbl_frames"),
          status("fld_status", "Status", [["New", COLORS.AMBER], ["Lenses ordered", COLORS.BLUE], ["Ready to pick up", COLORS.GREEN], ["Picked up", COLORS.GREY], ["Cancelled", COLORS.GREY]]),
          money("fld_total", "Total"),
          money("fld_paid", "Paid"),
          date("fld_ordered", "Ordered"),
          date("fld_ready_by", "Ready by"),
          longText("fld_notes", "Notes"),
        ],
      },
      ...(want.has("repairs")
        ? [
            {
              id: "tbl_repairs",
              label: "Repairs",
              primaryField: "fld_customer",
              fields: [
                link("fld_customer", "Customer", "tbl_customers", { required: true }),
                text("fld_what", "What needs doing"),
                status("fld_status", "Status", [["In", COLORS.AMBER], ["Sent out", COLORS.BLUE], ["Ready", COLORS.GREEN], ["Collected", COLORS.GREY]]),
                money("fld_price", "Price"),
                date("fld_promised", "Promised for"),
              ],
            } satisfies Table,
          ]
        : []),
    ];

    const openOrders = [
      { field: "fld_status", op: "neq" as const, value: optId("Picked up") },
      { field: "fld_status", op: "neq" as const, value: optId("Cancelled") },
    ];
    const pages: Page[] = [
      page("pg_today", "Today", "sun", 0, [
        block("blk_open", "number", [0, 0, 4, 1], { table: "tbl_orders", agg: "count", filters: openOrders }, { title: "Open orders" }),
        block("blk_ready", "number", [4, 0, 4, 1], { table: "tbl_orders", agg: "count", filters: [{ field: "fld_status", op: "eq", value: optId("Ready to pick up") }] }, { title: "Ready to pick up" }),
        ...(want.has("stock")
          ? [block("blk_low", "number", [8, 0, 4, 1], { table: "tbl_frames", agg: "count", filters: [{ field: "fld_stock", op: "lte", value: 1 }] }, { title: "Frames running low" })]
          : [block("blk_revenue", "number", [8, 0, 4, 1], { table: "tbl_orders", agg: "sum", field: "fld_total", filters: [{ field: "fld_ordered", op: "eq", value: "@this_month" }] }, { title: "Sold this month" })]),
        block("blk_next", "list", [0, 1, 12, 5], { table: "tbl_orders", filters: openOrders, sort: [{ field: "fld_ready_by", dir: "asc" }] }, { title: "Orders by ready date" }),
      ]),
      page("pg_orders", "Orders", "orders", 1, [block("blk_orders", "board", [0, 0, 12, 8], { table: "tbl_orders", groupBy: "fld_status" }, { title: "Orders" })]),
      page("pg_frames", "Frames", "products", 2, [block("blk_frames", "table", [0, 0, 12, 6], { table: "tbl_frames", sort: [{ field: "fld_name", dir: "asc" }] }, { title: "Frames" })]),
      page("pg_customers", "Customers", "users", 3, [block("blk_customers", "table", [0, 0, 12, 6], { table: "tbl_customers", sort: [{ field: "fld_name", dir: "asc" }] }, { title: "Customers" })]),
      ...(want.has("repairs")
        ? [page("pg_repairs", "Repairs", "wrench", 4, [block("blk_repairs", "board", [0, 0, 12, 8], { table: "tbl_repairs", groupBy: "fld_status" }, { title: "Repairs" })])]
        : []),
    ];

    const automations: Automation[] = [];
    if (want.has("stock")) {
      automations.push(
        automation({
          id: "aut_low_stock",
          label: "Tell me when a frame runs low",
          trigger: { type: "record_updated", table: "tbl_frames", field: "fld_stock" },
          conditions: [{ field: "fld_stock", op: "lte", value: 1 }],
          actions: [{ type: "notify", to: "owner" }],
        }),
      );
    }
    if (want.has("pickup")) {
      automations.push(
        automation({
          id: "aut_ready",
          label: "Tell the customer their glasses are ready",
          trigger: { type: "status_changed", table: "tbl_orders", field: "fld_status" },
          conditions: [{ field: "fld_status", op: "eq", value: optId("Ready to pick up") }],
          actions: [{ type: "send_message", channel: "email", to: "fld_customer", message: "Hi {{name}},\n\nYour glasses are ready to pick up. See you soon!\n\n{{business}}" }],
        }),
      );
    }

    return {
      blueprint: finish({
        version: 1,
        business: { ...business, type: "glasses_shop" },
        tables,
        pages,
        automations,
        connections: [],
        modules: ["orders", ...(want.has("stock") ? (["inventory"] as const) : []), ...(want.has("pickup") ? (["messaging"] as const) : [])],
      }),
      seed: [],
    };
  },
};
