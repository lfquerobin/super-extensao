export function getAuthHeaders(account: string, token: string): Record<string,string> {
  return {Authorization: "Bearer " + token, "x-pm-uid": account};
}
