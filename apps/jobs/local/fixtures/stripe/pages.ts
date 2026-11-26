/**
 * The two pages a person sees at the stand-in for Stripe: onboarding a
 * studio's account, and paying with a card. They say plainly what they are,
 * and never wear Stripe's name or look: on camera nobody should take them for
 * the real thing.
 */
const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);

const STYLE = `
  :root { color-scheme: light; font-family: system-ui, sans-serif; }
  body { margin: 0; background: #f2f1ee; color: #1d1d1b; }
  main { max-width: 26rem; margin: 3rem auto; padding: 2rem; background: #fff;
         border: 1px solid #d8d6cf; border-radius: 0.75rem; }
  .badge { display: inline-block; font-size: 0.8rem; padding: 0.2rem 0.6rem;
           border-radius: 999px; background: #fdecc8; color: #5a3d00; }
  h1 { font-size: 1.4rem; margin: 1rem 0 0.25rem; }
  .amount { font-size: 2rem; font-weight: 700; margin: 0.5rem 0 1.5rem; }
  label { display: block; font-weight: 600; margin: 1rem 0 0.35rem; }
  input { width: 100%; box-sizing: border-box; font-size: 1rem; padding: 0.65rem;
          border: 1px solid #a8a59b; border-radius: 0.4rem; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  button { margin-top: 1.5rem; width: 100%; font-size: 1.05rem; font-weight: 600;
           padding: 0.8rem; border: 0; border-radius: 0.4rem; background: #2d4b3f; color: #fff; }
  .error { margin-top: 1rem; padding: 0.75rem; border-radius: 0.4rem; background: #fbe3e1; color: #7a1712; }
  .hint { font-size: 0.85rem; color: #55534c; }
  a { color: #2d4b3f; }
`;

const page = (title: string, body: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<title>${escape(title)}</title><style>${STYLE}</style></head>` +
  `<body><main><span class="badge">Payment stand-in · test mode · not a real payment</span>${body}</main></body></html>`;

export function onboardingPage(input: { account: string; name: string; action: string }): string {
  return page(
    'Set up payments (stand-in)',
    `<h1>Set up payments for ${escape(input.name)}</h1>
     <p class="hint">The stand-in for the payment provider's onboarding. Account ${escape(input.account)}.</p>
     <form method="post" action="${escape(input.action)}">
       <label for="owner">Account holder</label>
       <input id="owner" name="owner" value="${escape(input.name)}" autocomplete="off">
       <button type="submit">Agree and submit</button>
     </form>`,
  );
}

export function checkoutPage(input: {
  business: string;
  item: string;
  amount: string;
  action: string;
  cancelUrl: string;
  error?: string;
}): string {
  return page(
    `Pay ${input.business} (stand-in)`,
    `<h1>Pay ${escape(input.business)}</h1>
     <p class="hint">${escape(input.item)}</p>
     <p class="amount">${escape(input.amount)}</p>
     <form method="post" action="${escape(input.action)}">
       <label for="card">Card number</label>
       <input id="card" name="card" inputmode="numeric" autocomplete="off" placeholder="4242 4242 4242 4242">
       <div class="row">
         <div><label for="expiry">Expiry</label>
           <input id="expiry" name="expiry" autocomplete="off" placeholder="MM / YY"></div>
         <div><label for="cvc">CVC</label>
           <input id="cvc" name="cvc" inputmode="numeric" autocomplete="off" placeholder="123"></div>
       </div>
       ${input.error === undefined ? '' : `<p class="error" role="alert">${escape(input.error)}</p>`}
       <button type="submit">Pay ${escape(input.amount)}</button>
     </form>
     <p class="hint">Test cards: 4242 4242 4242 4242 pays, 4000 0000 0000 9995 is declined.</p>
     <p><a href="${escape(input.cancelUrl)}">Back</a></p>`,
  );
}

export function messagePage(title: string, text: string): string {
  return page(title, `<h1>${escape(title)}</h1><p>${escape(text)}</p>`);
}
