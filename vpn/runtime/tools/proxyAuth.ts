// Requests are released on completion or network error.
const answered = new Set<string>();
type Request = Pick<chrome.webRequest.OnAuthRequiredDetails,"requestId">;
export function clearPending(request: Request) { answered.delete(request.requestId); }
export function markAsPending(request: Request) { if (request.requestId) answered.add(request.requestId); }
export function isPending(request: Request) { return answered.has(request.requestId); }
export function clearRequests() { answered.clear(); }
