import type {StoredWebsiteFilterList} from "../runtime/vpn/WebsiteFilter";
import {planGuard} from "./guard-plan.cjs";

export function directTrafficRules(
  config: StoredWebsiteFilterList | undefined,
  templates: chrome.declarativeNetRequest.Rule[],
): chrome.declarativeNetRequest.Rule[] {
  const resourceTypes = templates[0]!.condition.resourceTypes;
  return planGuard(config).map(({id, regex}, index): chrome.declarativeNetRequest.Rule => {
    const ruleId = 881000 + index;
    if (!id) return {
      id: ruleId, priority: 10004, action: {type: "allow"},
      condition: {regexFilter: regex, resourceTypes},
    };
    const template = templates.find(item => item.id === id)!;
    return {...template, id: ruleId, priority: template.action.type === "block" ? 10005 : 10006,
      condition: {...template.condition, regexFilter: regex}};
  });
}
