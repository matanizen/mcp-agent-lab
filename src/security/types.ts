export interface SecurityCheck { readonly id: string; readonly pass: boolean; readonly detail: string; }
export interface SecurityReport { readonly checks: readonly SecurityCheck[]; readonly passed: number; readonly total: number; readonly gatePass: boolean; }
export type SecurityTarget = { readonly kind: "http"; readonly url: string; readonly authToken?: string; readonly timeoutMs?: number } | { readonly kind: "stdio"; readonly serverCommand: string; readonly envPassthrough?: readonly string[]; readonly timeoutMs?: number };
