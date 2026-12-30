import { describe, expect, it } from "vitest";
import {
  budgetState,
  groupTasksByStatus,
  projectPriorityBadgeVariant,
  projectPriorityLabel,
  projectStatusBadgeVariant,
  projectStatusLabel,
  taskStatusBadgeVariant,
  taskStatusLabel,
} from "@/lib/projects";

function task(status: string, title: string) {
  return { id: title, status, title };
}

describe("project presentation helpers", () => {
  it("classifies budget tone", () => {
    expect(budgetState(1000, 799).tone).toBe("ok");
    expect(budgetState(1000, 800).tone).toBe("warning");
    expect(budgetState(1000, 1001).tone).toBe("over");
  });

  it("computes budget percentage and handles a missing budget", () => {
    expect(budgetState(1000, 500).percent).toBe(50);
    expect(budgetState(1000, 1000).tone).toBe("warning");
    expect(budgetState(0, 0).percent).toBe(0);
    expect(budgetState(0, 0).tone).toBe("ok");
    expect(budgetState(0, 250).percent).toBe(100);
    expect(budgetState(0, 250).tone).toBe("over");
  });

  it("groups tasks without dropping statuses", () => {
    const groups = groupTasksByStatus([task("todo", "a"), task("done", "b")]);
    expect(groups.done).toHaveLength(1);
    expect(groups.todo).toHaveLength(1);
    expect(groups.in_progress).toHaveLength(0);
    expect(groups.blocked).toHaveLength(0);
  });

  it("maps status and priority labels and badge tones", () => {
    expect(projectStatusLabel("on_hold")).toBe("On hold");
    expect(projectStatusLabel("nonsense")).toBe("Planned");
    expect(projectPriorityLabel("urgent")).toBe("Urgent");
    expect(taskStatusLabel("in_progress")).toBe("In progress");
    expect(projectStatusBadgeVariant("active")).toBe("success");
    expect(projectStatusBadgeVariant("on_hold")).toBe("warning");
    expect(projectPriorityBadgeVariant("urgent")).toBe("destructive");
    expect(taskStatusBadgeVariant("blocked")).toBe("warning");
    expect(taskStatusBadgeVariant("done")).toBe("success");
  });
});
