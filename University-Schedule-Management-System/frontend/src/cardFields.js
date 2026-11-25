// Stripe's card fields: they can only be loaded from Stripe itself, and only take colours and fonts from us.
const SOURCE = 'https://js.stripe.com/endive/stripe.js';
let loading = null;

export function loadStripe() {
  if (window.Stripe) return Promise.resolve(window.Stripe);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SOURCE;
      script.onload = () => window.Stripe ? resolve(window.Stripe) : reject(Error('Stripe is not available.'));
      script.onerror = () => { script.remove(); reject(Error('Stripe could not be loaded.')); };
      document.head.append(script);
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

// The fields do not see our stylesheets, so the colours of the current theme are read from the page as plain rgb values.
export function cardAppearance(page) {
  const style = getComputedStyle(page);
  const probe = document.createElement('i');
  probe.style.display = 'none';
  page.append(probe);
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const paint = value => { pen.fillStyle = value; pen.fillRect(0, 0, 1, 1); };
  const token = name => {
    probe.style.color = `var(${name})`;
    paint(card);
    paint(getComputedStyle(probe).color);
    return `rgb(${[...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).join(', ')})`;
  };
  let card = '#fff';
  card = token('--t-card');
  const dark = document.documentElement.dataset.theme === 'dark';
  const colors = { primary: token('--md-primary'), text: token('--md-on-surface'), muted: token('--md-on-surface-v'), line: token('--md-outline-v'), inset: token('--t-inset'), danger: token('--cx-danger') };
  probe.remove();
  const font = `Manrope, ${style.fontFamily.includes('Arial') ? 'Arial, ' : ''}sans-serif`;
  return {
    fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap' }],
    loader: 'never',
    appearance: {
      theme: dark ? 'night' : 'stripe',
      labels: 'above',
      variables: { fontFamily: font, fontSizeBase: '15px', fontWeightNormal: '600', spacingUnit: '4px', borderRadius: '13px', colorPrimary: colors.primary, colorBackground: colors.inset, colorText: colors.text, colorTextSecondary: colors.muted, colorTextPlaceholder: colors.muted, colorDanger: colors.danger, iconColor: colors.primary, tabIconSelectedColor: colors.primary, gridRowSpacing: '16px', gridColumnSpacing: '14px' },
      rules: {
        '.Label': { fontSize: '13px', fontWeight: '700', color: colors.muted, marginBottom: '7px' },
        '.Input': { padding: '13px 15px', border: `1.5px solid ${colors.line}`, backgroundColor: colors.inset, boxShadow: 'none' },
        '.Input:hover': { borderColor: colors.primary },
        '.Input:focus': { border: `1.5px solid ${colors.primary}`, boxShadow: `0 0 0 3px ${colors.primary.replace('rgb(', 'rgba(').replace(')', ', .18)')}`, outline: 'none' },
        '.Input--invalid': { border: `1.5px solid ${colors.danger}`, boxShadow: 'none' },
        '.Error': { fontSize: '13px', fontWeight: '600' },
        '.Tab, .AccordionItem, .Block': { border: `1.5px solid ${colors.line}`, backgroundColor: card, boxShadow: 'none' },
        '.Tab--selected, .Tab--selected:hover': { border: `1.5px solid ${colors.primary}`, backgroundColor: colors.inset, color: colors.primary, boxShadow: 'none' },
        '.TermsText': { fontSize: '12px', color: colors.muted }
      }
    }
  };
}
