import { describe, expect, it } from "vitest";
import { toolActivityKind } from "@/components/activity/activity";

describe("toolActivityKind", () => {
  it("maps known tools to an icon and verb phrase", () => {
    expect(toolActivityKind("bash")).toEqual({ icon: "terminal", label: "Running a command" });
    expect(toolActivityKind("grep")).toEqual({ icon: "search", label: "Searching the code" });
  });

  it("groups board tools and labels unknown tools by name", () => {
    expect(toolActivityKind("board_message_card")).toEqual({ icon: "team", label: "Using board tools" });
    expect(toolActivityKind("mystery")).toEqual({ icon: "tool", label: "Using mystery" });
  });
});
