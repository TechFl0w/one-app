import type { Automation, Field, Page, Table } from "@/schema/blueprint";
import { isoDate, localToday } from "@/engine/dates";
import { list, multi, type Question, type Seed, type Template } from "./types";
import { automation, block, date, derived, email, finish, link, longText, num, optId, page, status, text } from "./kit";

/**
 * Several projects (products, apps, channels, client work) run from one place: each project with
 * its tasks on a board, due dates on a calendar, milestones that follow their tasks, who's on what.
 */

const projects: Question & { kind: "list" } = {
  id: "projects",
  kind: "list",
  label: "Which projects are you running?",
  placeholder: "e.g. Mobile app",
  hint: "Each one gets its own page with its tasks.",
  max: 30,
  default: ["Website", "Mobile app"],
};
const team: Question & { kind: "list" } = {
  id: "team",
  kind: "list",
  label: "Who works on them?",
  placeholder: "e.g. Sam",
  hint: "Just you? Leave it as it is. You can add people later.",
  max: 30,
  default: ["Me"],
};
const extras: Question & { kind: "multi" } = {
  id: "extras",
  kind: "multi",
  label: "What should it handle?",
  options: [
    { id: "milestones", label: "Milestones", hint: "Releases, launches, deadlines" },
    { id: "time", label: "Track hours", hint: "Time spent per project" },
    { id: "reminders", label: "Remind me when tasks are due" },
    { id: "review", label: "Tell me when a task is ready for review" },
  ],
  default: ["milestones", "reminders"],
};

const S = optId;
const TASK_STATUS: [string, string][] = [
  ["To do", "#6E685D"],
  ["In progress", "#2B6CB0"],
  ["Review", "#B7791F"],
  ["Done", "#17694F"],
];
const OPEN_TASK = { field: "fld_t_status", op: "neq" as const, value: S("Done") };
const OVERDUE_TASK = [OPEN_TASK, { field: "fld_t_due", op: "lt" as const, value: "@today" }];
const ACTIVE_PROJECT = { field: "fld_p_status", op: "eq" as const, value: S("Active") };
const rollup = (f: Omit<Extract<Field, { type: "rollup" }>, "type">): Field => ({ type: "rollup", ...f }) as Field;
const recordPage = (id: string, label: string, table: string, blocks: Page["layout"]["blocks"]): Page => ({ id, label, menuOrder: 99, hidden: true, recordOf: table, layout: { columns: 12, blocks } });

export const projectsTemplate: Template = {
  id: "projects",
  label: "Manage projects",
  description: "Several projects or products in one place: tasks on a board, due dates, milestones, who's doing what.",
  businessType: "projects",
  questions: [projects, team, extras],
  build(business, answers) {
    const want = new Set(multi(answers, extras));
    const milestones = want.has("milestones");
    const time = want.has("time");

    const tables: Table[] = [
      {
        id: "tbl_projects",
        label: "Projects",
        primaryField: "fld_p_name",
        fields: [
          text("fld_p_name", "Project", true),
          status("fld_p_status", "Status", [["Idea", "#6E685D"], ["Active", "#17694F"], ["On hold", "#B7791F"], ["Done", "#2B6CB0"], ["Stopped", "#8A8273"]]),
          status("fld_p_kind", "Kind", [["Product"], ["App"], ["Content"], ["Client work"], ["Internal"]], "choice"),
          link("fld_p_lead", "Lead", "tbl_team"),
          longText("fld_p_goal", "Goal"),
          text("fld_p_url", "Link"),
          date("fld_p_start", "Started"),
          date("fld_p_target", "Target date"),
          rollup({ id: "fld_p_open", label: "Open tasks", from: "tbl_tasks", via: "fld_t_project", field: "fld_t_title", agg: "count", where: [OPEN_TASK] }),
          rollup({ id: "fld_p_done", label: "Done tasks", from: "tbl_tasks", via: "fld_t_project", field: "fld_t_title", agg: "count", where: [{ field: "fld_t_status", op: "eq", value: S("Done") }] }),
          rollup({ id: "fld_p_overdue", label: "Overdue", from: "tbl_tasks", via: "fld_t_project", field: "fld_t_title", agg: "count", where: OVERDUE_TASK }),
          { id: "fld_p_progress", label: "Progress", type: "formula", expression: "if(fld_p_open + fld_p_done > 0, round(fld_p_done * 100 / (fld_p_open + fld_p_done)), 0)", format: "percent" } as Field,
          ...(time ? [rollup({ id: "fld_p_hours", label: "Hours", from: "tbl_time", via: "fld_tm_project", field: "fld_tm_hours", agg: "sum" })] : []),
        ],
      },
      {
        id: "tbl_tasks",
        label: "Tasks",
        primaryField: "fld_t_title",
        fields: [
          text("fld_t_title", "Task", true),
          link("fld_t_project", "Project", "tbl_projects", { required: true }),
          status("fld_t_status", "Status", TASK_STATUS),
          status("fld_t_priority", "Priority", [["Low", "#8A8273"], ["Normal", "#2B6CB0"], ["High", "#B7791F"], ["Urgent", "#B42318"]], "choice"),
          link("fld_t_owner", "Who", "tbl_team"),
          date("fld_t_due", "Due"),
          ...(milestones ? [link("fld_t_milestone", "Milestone", "tbl_milestones")] : []),
          longText("fld_t_notes", "Notes"),
          ...(time ? [rollup({ id: "fld_t_hours", label: "Hours", from: "tbl_time", via: "fld_tm_task", field: "fld_tm_hours", agg: "sum" })] : []),
        ],
      },
      ...(milestones
        ? [
            {
              id: "tbl_milestones",
              label: "Milestones",
              primaryField: "fld_m_name",
              fields: [
                text("fld_m_name", "Milestone", true),
                link("fld_m_project", "Project", "tbl_projects", { required: true }),
                date("fld_m_due", "Due"),
                rollup({ id: "fld_m_open", label: "Open tasks", from: "tbl_tasks", via: "fld_t_milestone", field: "fld_t_title", agg: "count", where: [OPEN_TASK] }),
                rollup({ id: "fld_m_total", label: "Tasks", from: "tbl_tasks", via: "fld_t_milestone", field: "fld_t_title", agg: "count" }),
                // Follows its tasks and date, never set by hand (docs/data-rules.md).
                derived(
                  status("fld_m_status", "Status", [["Reached", "#17694F"], ["Late", "#B42318"], ["On track", "#2B6CB0"]]),
                  [
                    [[{ field: "fld_m_total", op: "gt", value: 0 }, { field: "fld_m_open", op: "eq", value: 0 }], "Reached"],
                    [[{ field: "fld_m_due", op: "lt", value: "@today" }], "Late"],
                  ],
                  "On track",
                ),
                longText("fld_m_notes", "Notes"),
              ],
            } satisfies Table,
          ]
        : []),
      {
        id: "tbl_team",
        label: "Team",
        primaryField: "fld_tm_name",
        fields: [
          text("fld_tm_name", "Name", true),
          email("fld_tm_email"),
          text("fld_tm_role", "Role"),
          rollup({ id: "fld_tm_open", label: "Open tasks", from: "tbl_tasks", via: "fld_t_owner", field: "fld_t_title", agg: "count", where: [OPEN_TASK] }),
        ],
      },
      ...(time
        ? [
            {
              id: "tbl_time",
              label: "Hours",
              primaryField: "fld_tm_project",
              openIn: "modal",
              fields: [
                link("fld_tm_project", "Project", "tbl_projects", { required: true }),
                link("fld_tm_task", "Task", "tbl_tasks"),
                link("fld_tm_who", "Who", "tbl_team"),
                date("fld_tm_day", "Day"),
                { ...num("fld_tm_hours", "Hours"), required: true, min: 0 } as Field,
                text("fld_tm_note", "What"),
              ],
            } satisfies Table,
          ]
        : []),
    ];

    const pages: Page[] = [
      page("pg_today", "Today", "sun", 0, [
        block("blk_t_hello", "header", [0, 0, 12, 2], undefined, {
          stats: [
            { table: "tbl_tasks", filters: [{ field: "fld_t_status", op: "eq", value: S("In progress") }], label: "task on the go|tasks on the go" },
            { table: "tbl_tasks", filters: [OPEN_TASK, { field: "fld_t_due", op: "eq", value: "@today" }], label: "due today", tone: "amber" },
            { table: "tbl_tasks", filters: OVERDUE_TASK, label: "overdue", tone: "red" },
          ],
          add: ["tbl_tasks", "tbl_projects"],
        }),
        block("blk_t_active", "number", [0, 2, 3, 2], { table: "tbl_projects", agg: "count", filters: [ACTIVE_PROJECT] }, { title: "Active projects", icon: "clipboard", tone: "accent", page: "pg_projects" }),
        block("blk_t_open", "number", [3, 2, 3, 2], { table: "tbl_tasks", agg: "count", filters: [OPEN_TASK] }, { title: "Open tasks", icon: "tasks", tone: "blue", page: "pg_tasks" }),
        block("blk_t_week", "number", [6, 2, 3, 2], { table: "tbl_tasks", agg: "count", filters: [OPEN_TASK, { field: "fld_t_due", op: "eq", value: "@this_week" }] }, { title: "Due this week", icon: "calendar", tone: "amber", page: "pg_schedule" }),
        block("blk_t_overdue", "number", [9, 2, 3, 2], { table: "tbl_tasks", agg: "count", filters: OVERDUE_TASK }, { title: "Overdue", icon: "alert", tone: "red", alert: true, page: "pg_tasks" }),
        block("blk_t_overdue_list", "list", [0, 4, 6, 4], { table: "tbl_tasks", filters: OVERDUE_TASK, sort: [{ field: "fld_t_due", dir: "asc" }] }, { title: "Overdue", tone: "red", fields: ["fld_t_project", "fld_t_owner", "fld_t_due"] }),
        block("blk_t_week_list", "list", [6, 4, 6, 4], { table: "tbl_tasks", filters: [OPEN_TASK, { field: "fld_t_due", op: "gte", value: "@today" }, { field: "fld_t_due", op: "lte", value: "@today+7d" }], sort: [{ field: "fld_t_due", dir: "asc" }] }, { title: "Due in the next 7 days", tone: "amber", fields: ["fld_t_project", "fld_t_owner", "fld_t_due", "fld_t_priority"] }),
        block("blk_t_projects", "list", [0, 8, 12, 4], { table: "tbl_projects", filters: [ACTIVE_PROJECT], sort: [{ field: "fld_p_name", dir: "asc" }] }, { title: "Active projects", tone: "accent", fields: ["fld_p_open", "fld_p_overdue", "fld_p_progress", "fld_p_target"] }),
      ]),
      page("pg_projects", "Projects", "clipboard", 1, [
        block("blk_p_table", "table", [0, 0, 12, 8], { table: "tbl_projects", sort: [{ field: "fld_p_name", dir: "asc" }] }, {
          title: "Projects",
          columns: ["fld_p_name", "fld_p_status", "fld_p_kind", "fld_p_lead", "fld_p_open", "fld_p_overdue", "fld_p_progress", "fld_p_target"],
        }),
      ]),
      page("pg_tasks", "Tasks", "tasks", 2, [
        block("blk_tk_board", "board", [0, 0, 12, 8], { table: "tbl_tasks", groupBy: "fld_t_status", sort: [{ field: "fld_t_due", dir: "asc" }] }, { title: "Drag a task to its next stage, or tap the button", nextButton: true, fields: ["fld_t_project", "fld_t_owner", "fld_t_due", "fld_t_priority"] }),
      ]),
      page("pg_schedule", "Schedule", "calendar", 3, [
        block("blk_cal", "calendar", [0, 0, 12, 8], { table: "tbl_tasks", field: "fld_t_due" }, { title: "Due dates", view: "month" }),
      ]),
      ...(milestones
        ? [
            page("pg_milestones", "Milestones", "star", 4, [
              block("blk_m_table", "table", [0, 0, 12, 8], { table: "tbl_milestones", sort: [{ field: "fld_m_due", dir: "asc" }] }, { title: "Milestones", columns: ["fld_m_name", "fld_m_project", "fld_m_status", "fld_m_due", "fld_m_open", "fld_m_total"] }),
            ]),
          ]
        : []),
      ...(time
        ? [
            page("pg_time", "Hours", "clock", 5, [
              block("blk_tm_week", "number", [0, 0, 4, 2], { table: "tbl_time", agg: "sum", field: "fld_tm_hours", filters: [{ field: "fld_tm_day", op: "eq", value: "@this_week" }] }, { title: "Hours this week", icon: "clock", tone: "blue" }),
              block("blk_tm_month", "number", [4, 0, 4, 2], { table: "tbl_time", agg: "sum", field: "fld_tm_hours", filters: [{ field: "fld_tm_day", op: "eq", value: "@this_month" }] }, { title: "Hours this month", icon: "clock", tone: "accent" }),
              block("blk_tm_table", "table", [0, 2, 12, 7], { table: "tbl_time", sort: [{ field: "fld_tm_day", dir: "desc" }] }, { title: "Hours", columns: ["fld_tm_day", "fld_tm_project", "fld_tm_task", "fld_tm_who", "fld_tm_hours", "fld_tm_note"] }),
            ]),
          ]
        : []),
      page("pg_team", "Team", "team", 6, [
        block("blk_team", "table", [0, 0, 12, 6], { table: "tbl_team", sort: [{ field: "fld_tm_name", dir: "asc" }] }, { title: "Team", columns: ["fld_tm_name", "fld_tm_role", "fld_tm_email", "fld_tm_open"] }),
      ]),

      recordPage("pg_r_project", "Project", "tbl_projects", [
        block("blk_rp_hero", "details", [0, 0, 12, 3], { table: "tbl_projects" }, { part: "hero" }),
        block("blk_rp_board", "board", [0, 3, 8, 6], { table: "tbl_tasks", groupBy: "fld_t_status", filters: [{ field: "fld_t_project", op: "eq", value: "@record" }], sort: [{ field: "fld_t_due", dir: "asc" }] }, { title: "Tasks", nextButton: true, fields: ["fld_t_owner", "fld_t_due", "fld_t_priority"] }),
        block("blk_rp_facts", "details", [8, 3, 4, 6], { table: "tbl_projects" }, { part: "facts" }),
        ...(milestones
          ? [block("blk_rp_milestones", "table", [0, 9, 8, 3], { table: "tbl_milestones", filters: [{ field: "fld_m_project", op: "eq", value: "@record" }], sort: [{ field: "fld_m_due", dir: "asc" }] }, { title: "Milestones", columns: ["fld_m_name", "fld_m_status", "fld_m_due", "fld_m_open"] })]
          : []),
        ...(time
          ? [block("blk_rp_time", "table", [0, 12, 8, 3], { table: "tbl_time", filters: [{ field: "fld_tm_project", op: "eq", value: "@record" }], sort: [{ field: "fld_tm_day", dir: "desc" }] }, { title: "Hours", columns: ["fld_tm_day", "fld_tm_task", "fld_tm_who", "fld_tm_hours"] })]
          : []),
        block("blk_rp_activity", "activity", [8, 9, 4, 6], { table: "tbl_projects" }),
      ]),
      recordPage("pg_r_task", "Task", "tbl_tasks", [
        block("blk_rt_details", "details", [0, 0, 8, 6], { table: "tbl_tasks" }),
        block("blk_rt_activity", "activity", [8, 0, 4, 6], { table: "tbl_tasks" }),
        ...(time
          ? [block("blk_rt_time", "table", [0, 6, 8, 3], { table: "tbl_time", filters: [{ field: "fld_tm_task", op: "eq", value: "@record" }], sort: [{ field: "fld_tm_day", dir: "desc" }] }, { title: "Hours", columns: ["fld_tm_day", "fld_tm_who", "fld_tm_hours", "fld_tm_note"] })]
          : []),
      ]),
      ...(milestones
        ? [
            recordPage("pg_r_milestone", "Milestone", "tbl_milestones", [
              block("blk_rm_details", "details", [0, 0, 5, 5], { table: "tbl_milestones" }),
              block("blk_rm_tasks", "table", [5, 0, 7, 5], { table: "tbl_tasks", filters: [{ field: "fld_t_milestone", op: "eq", value: "@record" }], sort: [{ field: "fld_t_due", dir: "asc" }] }, { title: "Tasks", columns: ["fld_t_title", "fld_t_status", "fld_t_owner", "fld_t_due"] }),
            ]),
          ]
        : []),
      recordPage("pg_r_person", "Person", "tbl_team", [
        block("blk_rr_details", "details", [0, 0, 5, 5], { table: "tbl_team" }),
        block("blk_rr_tasks", "table", [5, 0, 7, 5], { table: "tbl_tasks", filters: [{ field: "fld_t_owner", op: "eq", value: "@record" }, OPEN_TASK], sort: [{ field: "fld_t_due", dir: "asc" }] }, { title: "Open tasks", columns: ["fld_t_title", "fld_t_project", "fld_t_status", "fld_t_due"] }),
      ]),
    ];
    const badges: Record<string, NonNullable<Page["badge"]>> = {
      pg_tasks: { source: { table: "tbl_tasks", filters: OVERDUE_TASK }, label: "late", tone: "red" },
      pg_projects: { source: { table: "tbl_projects", filters: [ACTIVE_PROJECT] }, tone: "accent" },
    };
    for (const p of pages) if (badges[p.id]) p.badge = badges[p.id];

    // Conditions are checked again right before acting (docs/data-rules.md).
    const automations: Automation[] = [];
    if (want.has("reminders"))
      automations.push(
        automation({
          id: "aut_task_due",
          label: "Remind me on the day a task is due",
          trigger: { type: "date_reached", table: "tbl_tasks", field: "fld_t_due", offset: "+0d" },
          conditions: [OPEN_TASK],
          actions: [{ type: "notify", message: "Due today: {{fld_t_title}}." }],
        }),
      );
    if (want.has("review"))
      automations.push(
        automation({
          id: "aut_task_review",
          label: "Tell me when a task is ready for review",
          trigger: { type: "status_changed", table: "tbl_tasks", field: "fld_t_status" },
          conditions: [{ field: "fld_t_status", op: "eq", value: S("Review") }],
          actions: [{ type: "notify", message: "Ready for review: {{fld_t_title}}." }],
        }),
      );

    const today = isoDate(localToday(new Date(), business.timezone));
    const inDays = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const people = list(answers, team);
    const seed: Seed[] = [
      ...people.map((name, i): Seed => ({ table: "tbl_team", ref: `person${i}`, data: { fld_tm_name: name } })),
      ...list(answers, projects).flatMap((name, i): Seed[] => [
        { table: "tbl_projects", ref: `project${i}`, data: { fld_p_name: name, fld_p_status: S("Active"), ...(people.length ? { fld_p_lead: "@ref:person0" } : {}) } },
        // One task each, so every board starts with something to drag.
        { table: "tbl_tasks", data: { fld_t_title: `Plan the next steps for ${name}`.slice(0, 200), fld_t_project: `@ref:project${i}`, fld_t_status: S("To do"), fld_t_priority: S("Normal"), fld_t_due: inDays(7), ...(people.length ? { fld_t_owner: "@ref:person0" } : {}) } },
      ]),
    ];

    return {
      blueprint: finish({
        version: 1,
        business: { ...business, type: "projects" },
        tables,
        pages,
        automations,
        connections: [],
        modules: [],
      }),
      seed,
    };
  },
};
