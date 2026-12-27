// AIA-11 (errata 2026-12-27): whether a requirement gives a reason for a firewall. One is billed by the request, so at
// high traffic it can cost more than the rest of a design. A draft keeps it whenever there is a reason; only a text
// without one may lose it, and the draft then says so.

const REASON =
  /\b(?:waf|firewalls?|bots?|scrap(?:ers?|ing)|attack\w*|ddos|abus\w+|malicious|hack\w*|injection|secur\w*|protect\w*|pci|hipaa|gdpr|soc ?2|iso ?27001|complian\w*|regulat\w*|audit\w*|sensitive|confidential)\b/i;

export const asksForFirewall = (text: string): boolean => REASON.test(text);

const LIMITS =
  /\b(?:rate.?limit\w*|throttl\w*|flood\w*|overload\w*|waiting room|usage limits?|quotas?|limits? (?:per|for each|on)|fair\w*|slow(?:s|ing)? down (?:the )?others?)\b/i;

/** Whether a requirement gives a reason to hold requests back at the entrance: a limit, or one for a firewall. */
export const asksForAdmission = (text: string): boolean =>
  asksForFirewall(text) || LIMITS.test(text);

const GATEWAY_FEATURES =
  /\b(?:api keys?|usage plans?|usage limits?|quotas?|rate.?limit\w*|throttl\w*|(?:per|for each|every) (?:api )?(?:client|customer|tenant|partner|consumer)|public api|developers?|validat\w*)\b/i;

/** Whether a requirement gives a reason for API keys, usage plans or checked requests, which only a gateway has. */
export const asksForGatewayFeatures = (text: string): boolean => GATEWAY_FEATURES.test(text);
