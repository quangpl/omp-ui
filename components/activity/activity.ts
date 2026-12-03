// Tool calls turned into "what is this agent doing" icons and labels (agent log).

export type ActivityIcon =
  | "terminal"
  | "read"
  | "edit"
  | "search"
  | "delegate"
  | "team"
  | "web"
  | "advisor"
  | "plan"
  | "inspect"
  | "think"
  | "write"
  | "status"
  | "error"
  | "tool";

export interface ToolActivityKind {
  icon: ActivityIcon;
  /** Short verb phrase: "Running a command". */
  label: string;
}

const TOOL_ACTIVITY: Record<string, ToolActivityKind> = {
  bash: { icon: "terminal", label: "Running a command" },
  eval: { icon: "terminal", label: "Running code" },
  read: { icon: "read", label: "Reading" },
  edit: { icon: "edit", label: "Editing code" },
  write: { icon: "edit", label: "Writing a file" },
  ast_edit: { icon: "edit", label: "Refactoring" },
  grep: { icon: "search", label: "Searching the code" },
  glob: { icon: "search", label: "Looking for files" },
  find: { icon: "search", label: "Looking for files" },
  ast_grep: { icon: "search", label: "Searching the code" },
  task: { icon: "delegate", label: "Starting subagents" },
  web_search: { icon: "web", label: "Searching the web" },
  fetch: { icon: "web", label: "Fetching a page" },
  browser: { icon: "web", label: "Using the browser" },
  ask_advisor: { icon: "advisor", label: "Asking the advisor" },
  todo: { icon: "plan", label: "Planning steps" },
  wait: { icon: "delegate", label: "Waiting on subagents" },
  memory_search: { icon: "search", label: "Recalling memory" },
  memory_save: { icon: "write", label: "Saving a memory" },
  lsp: { icon: "inspect", label: "Inspecting code" },
};

/** What a tool call looks like as an activity: icon and verb phrase. */
export function toolActivityKind(name: string): ToolActivityKind {
  const known = TOOL_ACTIVITY[name];
  if (known) return known;
  if (name.startsWith("board_")) return { icon: "team", label: "Using board tools" };
  return { icon: "tool", label: `Using ${name}` };
}
