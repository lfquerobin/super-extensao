const authPending = new Set<string | number>();

export interface WithIdentifiableRequest {
	requestId: string | number;
}

export const clearPending = ({requestId}: WithIdentifiableRequest): void => {
	authPending.delete(requestId);
};

export const markAsPending = ({requestId}: WithIdentifiableRequest) => {
	authPending.add(requestId);
};

export const isPending = ({requestId}: WithIdentifiableRequest): boolean =>
	authPending.has(requestId);
