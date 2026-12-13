// Fields consumed by the plan policy, catalog and account panel.
export type User = {
  VPN: {
    Name: string;
    Groups?: string[];
    PlanName: string;
    PlanTitle?: string;
    MaxTier: number;
    BrowserExtension?: boolean;
    BrowserExtensionPlan?: string | null;
    MaxConnect: number;
    Status: number;
  };
};
export type UserResult = { User: User; Code: number };
export function isUserResult(value: unknown): value is UserResult {
  const profile = (value as UserResult)?.User?.VPN;
  return !!profile && typeof profile === "object";
}
