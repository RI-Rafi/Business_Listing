// CheckoutPage.jsx and SalaryCheckoutPage.jsx share these radio buttons. Each parent submits its own cash method.
export function PaymentMethods({
  cashLabel, cashDescription, onlineMode, onlineUnavailable, online, setOnline, disabled,
}) {
  const local = onlineMode === 'demo';
  return <fieldset className="payment-methods" disabled={disabled}>
    <legend>Payment method</legend>
    <label>
      <input type="radio" name="payment" checked={!online} onChange={() => setOnline(false)} />
      <span><strong>{cashLabel}</strong><small>{cashDescription}</small></span>
    </label>
    <label>
      <input type="radio" name="payment" checked={online} disabled={!onlineMode || !!onlineUnavailable}
        onChange={() => setOnline(true)} />
      <span><strong>{local ? 'Local demo' : 'SSLCommerz · Sandbox'}</strong>
        <small>{onlineUnavailable || (local
          ? 'Try a payment on this device.' : 'Test only. No money moves.')}</small>
      </span>
    </label>
  </fieldset>;
}

export function SandboxNotice({ testbox, children }) {
  return <small className="payment-hint">
    {children}{!testbox && ' Use test details only.'}
  </small>;
}

// Keep the input names and limits in sync with contactFields in server/src/modules/payments/payment-fields.js.
export function ContactFields({ phone }) {
  return <div className="delivery-fields">
    <label>Phone number
      <input required name="phone" type="tel" autoComplete="tel" defaultValue={phone}
        maxLength="20" pattern="[+]?[0-9](?:[ \-]?[0-9]){6,14}" placeholder="01XXXXXXXXX"
        title="Enter a phone number with 7 to 15 digits." />
    </label>
    <label>Street address
      <input required name="address" autoComplete="street-address" minLength="3" maxLength="100" placeholder="House, road and area" />
    </label>
    <div>
      <label>City<input required name="city" autoComplete="address-level2" minLength="2" maxLength="50" /></label>
      <label>Postcode<input required name="postcode" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{4}" maxLength="4" placeholder="4 digits" /></label>
    </div>
  </div>;
}

// Only the local demo uses this list. SSLCommerz hosts its own payment choices.
export function DemoMethods({ channel, setChannel }) {
  return <div className="demo-methods">
    <strong>Choose a test payment method</strong>
    <div>{['bKash', 'Nagad', 'Visa', 'Mastercard'].map(name =>
      <button type="button" key={name} aria-pressed={channel === name} onClick={() => setChannel(name)}>{name}</button>
    )}</div>
    <small>Continue to simulate a successful, failed or cancelled payment. No card number or PIN is needed.</small>
  </div>;
}
