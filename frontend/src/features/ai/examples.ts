/** Example requirements (AIA-FR-17). With simulated AI, `ai/fixtures/index.json` answers exactly these texts. */
export const DRAFT_EXAMPLES = [
  {
    label: 'Flash sale',
    text: 'Flash-sale checkout, 2,000 RPS normally, 10× peaks, $3,000/month',
  },
  {
    label: 'Booking marketplace',
    text: 'Experience booking marketplace: customers search listings with photos, book and pay online; hotels are booked through a partner API, admins approve listings and reminders go out by email. $4,000/month',
  },
  {
    label: 'Data pipeline',
    text: 'Data pipeline: devices send events that must never be lost, and partners drop files every night for the warehouse. $5,000/month',
  },
  {
    label: 'SaaS',
    text: 'Multi-tenant SaaS: isolated tenants, usage-based billing, monthly subscriptions and customer webhooks. $8,000/month',
  },
] as const;

export const QUESTION_EXAMPLES = [
  'What components does this design use?',
  'Is this design secure?',
  'Why is the database amber?',
  'What happens at 3× traffic?',
  'Do we need API Gateway here?',
  'How does cache-aside work?',
] as const;
