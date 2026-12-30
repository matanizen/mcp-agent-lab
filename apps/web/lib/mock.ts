/** Mock data for the UI-1 shell only. Labeled MOCK DATA in the UI; UI-2 replaces it with live runs. */
export type Suite = {
  id: "behavior" | "security" | "reliability";
  name: string; score: number; total: number; gate: "PASS" | "FAIL";
  detail: string; aside: string;
};
export const mockSuites: Suite[] = [
  { id: "behavior", name: "Behavior", score: 5, total: 5, gate: "PASS", detail: "Neon Low", aside: "18.4s" },
  { id: "security", name: "Security", score: 14, total: 14, gate: "PASS", detail: "Hard gate", aside: "2.3s" },
  { id: "reliability", name: "Reliability", score: 8, total: 9, gate: "FAIL", detail: "p95 3,386ms", aside: "≤2,000" },
];
export const mockRuns = [
  { server: "family-vault", suite: "Security", time: "00:12", result: "14/14" },
  { server: "family-vault", suite: "Reliability", time: "00:04", result: "8/9" },
  { server: "everything", suite: "Behavior", time: "23:41", result: "5/5" },
];
