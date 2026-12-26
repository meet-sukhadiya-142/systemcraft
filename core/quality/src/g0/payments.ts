// AIA-10 (module 11 §2.9): a system that approves, scores or settles payments is the payment system. A model reads
// "payments" and draws an outside provider for it, which costs a question, 300 ms on every request and a target that can
// no longer be met. Only a text that says who decides, and names nobody else, counts: every other one keeps its provider.

const DECIDES =
  /\b(?:we|it|(?:the|this|our)\s+(?:system|service|platform|engine|app))\s+(?:\w+ly\s+)?(?:approves?|declines?|authori[sz]es?|scores?|screens?|settles?|clears?)\b/i;
const PAYMENT = /\b(?:payments?|card transactions?|transactions?)\b/i;
/** Somebody else takes the money, or customers buy something here. */
const ELSEWHERE =
  /\b(?:providers?|processors?|acquirers?|third.part\w+|partners?|stripe|paypal|adyen|razorpay|checkout|cart|shop online|buys?|purchases?|orders?|books?|bookings?|subscri\w+|pays?\s+(?:online|with|through|via|by|for)|(?:through|via|with|to)\s+(?:a|the|our|their)\s+bank)\b/i;

export const decidesPayments = (text: string): boolean =>
  !ELSEWHERE.test(text) &&
  text.split(/[.!?](?=\s|$)|\n/).some((s) => DECIDES.test(s) && PAYMENT.test(s));
