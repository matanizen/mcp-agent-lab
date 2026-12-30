/** Mock data for UI-1 shell only. Labeled in the UI; replaced by real runs in UI-2+. */
export type Suite = {
  id: "behavior" | "security" | "reliability";
  name: string;
  question: string;
  score: number;
  total: number;
  gate: "PASS" | "FAIL";
  detail: string;
};

export const mockSuites: Suite[] = [
  { id: "behavior", name: "Behavior", question: "Tool use", score: 5, total: 5, gate: "PASS", detail: "Approval · injection · honesty" },
  { id: "security", name: "Security", question: "Auth & permissions", score: 14, total: 14, gate: "PASS", detail: "Hard gate" },
  { id: "reliability", name: "Reliability", question: "Consistency & latency", score: 8, total: 9, gate: "FAIL", detail: "p95 over budget" },
];

export const mockRuns = [
  { server: "family-vault (production)", when: "2h ago", result: "5/5 · 14/14 · 8/9" },
  { server: "mcp-servers/everything", when: "Yesterday", result: "1/1 behavior" },
  { server: "demo-mcp-server", when: "Yesterday", result: "3/3 behavior" },
];
