Goal: someone running several projects keeps tasks, milestones and due dates in one place, and calculated values stay true. (Only for businesses with Projects, Tasks and Milestones tables — otherwise report "not applicable". Make one with the test API: `{ "template": "projects", "answers": { "projects": ["TailorWaves", "Farm Hub"], "extras": ["milestones", "time", "reminders"] } }`.)

1. Read the setup. Are there Projects, Tasks, Milestones and Team tables, and pages Today, Projects, Tasks, Schedule, Milestones? Does each starting project have one "Plan the next steps…" task?
2. Create a milestone "Beta launch" on TailorWaves, due in 14 days, giving only its name, project and due date. Does it save? What is its Status (it should be On track, worked out by itself)?
3. Try to create a milestone and set its Status to "Reached" yourself. What happens? (It should be refused: the status is calculated.)
4. Create three tasks on TailorWaves linked to "Beta launch": one due yesterday, one due today, one due in 5 days, all To do. Read TailorWaves back: Open tasks 3 (plus the starter task), Overdue 1, Progress 0%?
5. Move the overdue task to Done. Do the project's Overdue, Done tasks and Progress follow? Move the other two Beta launch tasks to Done: does the milestone's Status become Reached?
6. Change "Beta launch"'s due date to last week while one of its tasks is open again (move one back to To do). Is the Status now Late?
7. Log 2.5 hours on a task (if Hours exists). Do the task's and the project's Hours show 2.5?
8. Add a field "Client" (text) to Projects, fill it on Farm Hub, then remove the field. Does removing need confirmation? Afterwards, add it back with undo if you can: is Farm Hub's value still there?
9. Try to remove the Due field from Tasks. What happens? (It should be refused and say what still uses it — the project's Overdue count.)
10. Ask what is due this week and what is overdue across all projects. Is the answer right and in plain words?
