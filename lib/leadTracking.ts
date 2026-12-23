/** Stable reporting dimensions; retain the existing generate_lead/Lead event. */
const FORMS: Record<string, { form_id: string; lead_type: string }> = {
  'Contact Form': { form_id: 'contact', lead_type: 'enquiry' },
  'Free Power Assessment': { form_id: 'free_power_assessment', lead_type: 'power_assessment' },
  'Distributor Application': { form_id: 'distributor', lead_type: 'partnership' },
  'Technical Support': { form_id: 'technical_support', lead_type: 'support' },
  'Careers Application': { form_id: 'careers', lead_type: 'careers' },
};

export function leadTrackingData(data: Record<string, unknown> = {}): Record<string, unknown> {
  const dimensions = typeof data.content_name === 'string' ? FORMS[data.content_name] : undefined;
  // Only explicit reporting metadata is permitted; never forward raw form data.
  const result: Record<string, unknown> = { ...dimensions };
  for (const key of ['content_name', 'content_category']) {
    if (typeof data[key] === 'string') result[key] = data[key];
  }
  return result;
}
