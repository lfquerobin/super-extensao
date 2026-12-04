import type {WebsiteFilter} from './WebsiteFilter';

export const getDomainFilterList = (websites: WebsiteFilter[]): string[] => {
	const domainList: string[] = [];

	websites.forEach((exclusion) => {
		const stored = exclusion.domain.trim().toLowerCase().replace(/\.$/, '');
		let hostname = stored;
		if (/[^\x00-\x7f]/.test(stored) && !/[\s/#?@:\\%]/.test(stored)) {
			try { hostname = new URL('https://' + stored).hostname.replace(/\.$/, ''); }
			catch { /* Keep invalid legacy values unmatched. */ }
		}
		domainList.push(
			hostname,
			...(exclusion.withSubDomains ? ['.' + hostname] : []),
		);
	});

	return domainList;
};
