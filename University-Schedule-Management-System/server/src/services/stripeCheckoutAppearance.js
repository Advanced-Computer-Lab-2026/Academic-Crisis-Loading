import { readFile } from 'node:fs/promises';

// How the card checkout page looks. Stripe keeps the layout of that page, the rest is sent with every new checkout.
export const CHECKOUT_STYLE_VERSION = '2025-09-30.clover';
const BRANDING = {
  display_name: 'University Schedule',
  background_color: '#3F287F',
  button_color: '#6744C2',
  border_style: 'rounded',
  font_family: 'nunito'
};

const KINDS = { new: 'New course', repeated: 'Repeated course' };
const price = piasters => `EGP ${(piasters / 100).toLocaleString('en-US', { minimumFractionDigits: piasters % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// One line for every course: its type, hours and price per hour.
export function checkoutLines(allocations, term) {
  const semester = term?.season && term?.academicYear ? `${term.season} ${term.academicYear}` : '';
  return allocations.map(item => ({
    name: `Extra hours: ${item.code}`,
    description: [semester, KINDS[item.kind], `${item.hours} credit ${item.hours === 1 ? 'hour' : 'hours'} × ${price(item.pricePerHourPiasters)} per hour`].filter(Boolean).join(' · '),
    picture: item.kind === 'repeated' ? 'repeated-course' : 'new-course',
    amountPiasters: item.amountPiasters
  }));
}

// Stripe only shows pictures it can reach, so they are stored with Stripe once and reused by every checkout.
let stored = null;
async function storePicture(name, purpose, key) {
  const form = new FormData();
  form.append('purpose', purpose);
  form.append('file_link_data[create]', 'true');
  form.append('file', new Blob([await readFile(new URL(`../assets/checkout/${name}.png`, import.meta.url))], { type: 'image/png' }), `${name}.png`);
  const response = await fetch('https://files.stripe.com/v1/files', { signal: AbortSignal.timeout(6000), method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  const file = await response.json();
  const url = file.links?.data?.[0]?.url;
  if (!response.ok || !url) throw Error(file.error?.message || `The ${name} picture could not be stored.`);
  return [name, url];
}

// A checkout without pictures still works, so a failure here never stops a payment.
export async function checkoutPictures(key) {
  if (!stored) {
    stored = Promise.all([
      storePicture('icon', 'business_icon', key), storePicture('new-course', 'business_logo', key), storePicture('repeated-course', 'business_logo', key)
    ]).then(Object.fromEntries);
  }
  try {
    return await stored;
  } catch (error) {
    stored = null;
    console.warn('Checkout pictures are not available:', error.message);
    return {};
  }
}

export function appearanceParams(lines, pictures) {
  const params = { submit_type: 'pay', locale: 'en' };
  for (const [name, value] of Object.entries(BRANDING)) params[`branding_settings[${name}]`] = value;
  if (pictures.icon) Object.assign(params, { 'branding_settings[icon][type]': 'url', 'branding_settings[icon][url]': pictures.icon });
  lines.forEach((line, index) => {
    if (pictures[line.picture]) params[`line_items[${index}][price_data][product_data][images][0]`] = pictures[line.picture];
  });
  return params;
}
