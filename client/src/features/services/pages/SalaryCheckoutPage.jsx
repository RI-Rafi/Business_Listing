import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { ContactFields, DemoMethods, PaymentMethods, SandboxNotice } from '../../payments/PaymentFields.jsx';
import { money } from '../../payments/PaymentSummary.jsx';
import { dayLabel, elapsed, monthLabel, timeLabel } from '../workTime.js';
import '../work.css';

export default function SalaryCheckoutPage() {
  const { businessId, workerId, month } = useParams();
  const navigate = useNavigate();
  const [quote, setQuote] = useState(null);
  const [online, setOnline] = useState(false);
  const [channel, setChannel] = useState('bKash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const back = `/businesses/${businessId}/employees?` + new URLSearchParams({ person: workerId, month });

  useEffect(() => {
    const controller = new AbortController();
    // POST /api/payments/salary/quote → server/src/modules/service-people/salary.routes.js → quoteSalary in salary.js.
    // work-report.js totals the time worked through the review time, including an active shift.
    apiRequest('/payments/salary/quote', {
      method: 'POST', body: JSON.stringify({ businessId, workerId, month }), signal: controller.signal,
    }).then(data => {
      if (!controller.signal.aborted) setQuote(data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [businessId, workerId, month]);

  const method = online ? quote?.onlineMode : 'cash';
  // The quote returns poisha. due is unpaid cash and onlineDue excludes earnings already covered by a test.
  const amount = online ? quote?.onlineDue : quote?.due;
  const test = Boolean(quote?.testId);
  const billing = method === 'sslcommerz' && !quote.testbox;

  async function submit(event) {
    event.preventDefault();
    if (!quote || busy || !amount || (online && (!method || quote.onlineUnavailable))) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      // Send the review time (through) and expected amounts so the server can check the same period again.
      // See database/migrations/021_salary_payments.sql for payroll and 022_salary_demos.sql + 023_salary_sandbox.sql for custom tests.
      const payment = await apiRequest('/payments/salary', {
        method: 'POST',
        body: JSON.stringify({
          businessId, workerId, month, method, testId: quote.testId, through: quote.through,
          expectedEarned: quote.earned, expectedAmount: amount,
          confirmed: test || fields.confirmed === 'on',
          billing: billing ? fields : undefined,
          demo: method === 'demo' ? { channel, outcome: 'simulated' } : undefined,
        }),
      });
      // Only hosted checkout redirects to SSLCommerz. The return route sends the owner back to this employee's records.
      if (payment.gatewayUrl) {
        window.location.assign(payment.gatewayUrl);
        return;
      }
      navigate(back + '&paymentId=' + payment.id + '#salary', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return <section className="payment-page salary-checkout">
    <Link className="text-link" to={back + '#salary'}>← Employee records</Link>
    <h1>Pay salary</h1>
    {!quote ? (error ? <p className="form-error" role="alert">{error}</p>
      : <p role="status">Calculating salary…</p>) :
      <form className="checkout-layout" onSubmit={submit}>
        <div className="payment-panel">
          <h2>{quote.employee}</h2>
          <p className="payment-muted">{quote.business} · {monthLabel(month)}</p>
          <PaymentMethods cashLabel="Cash"
            cashDescription={test ? 'Test a cash payment.' : 'Record cash already paid.'}
            onlineMode={quote.onlineMode} onlineUnavailable={quote.onlineUnavailable}
            online={online} setOnline={setOnline} disabled={busy} />
          {method === 'sslcommerz' && (!test || billing) && <SandboxNotice testbox={quote.testbox}>
            The employee will receive a test receipt.
          </SandboxNotice>}
          {billing && <><h3>Owner billing details</h3><ContactFields /></>}
          {method === 'demo' && <DemoMethods channel={channel} setChannel={setChannel} />}
          {!test && !online && <label className="salary-confirm">
            <input type="checkbox" required name="confirmed" disabled={busy} />
            I paid {quote.employee} {money(amount / 100)} in cash.
          </label>}
        </div>
        <aside className="payment-panel checkout-summary">
          <h2>Salary summary</h2>
          <div className="payment-summary" aria-live="polite">
            {test ? <div className="summary-items">
              <strong>Custom test balance</strong>
              <small>Both methods send a test receipt and leave wages unchanged.</small>
            </div> : <>
              <div className="payment-line"><span>Time worked</span><strong>{elapsed(quote.seconds)}</strong></div>
              <div className="payment-line"><span>Total earned</span><span>{money(quote.earned / 100)}</span></div>
              <div className="payment-line"><span>Cash paid</span><span>{money(quote.paid / 100)}</span></div>
              {online && amount < quote.due && <div className="payment-line">
                <span>Already tested</span><span>{money((quote.due - amount) / 100)}</span>
              </div>}
            </>}
            <div className="payment-line payment-total">
              <strong>{test || online ? 'Test amount' : 'Total due'}</strong><strong>{money(amount / 100)}</strong>
            </div>
            {!test && quote.running && <small>Through {dayLabel(quote.through)}, {timeLabel(quote.through)} (Dhaka).
              Later work counts toward the next payment.</small>}
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button" disabled={busy || !amount}>
            {busy ? 'Processing…' : method === 'sslcommerz' ? 'Continue to SSLCommerz'
              : online || test ? 'Record test payment' : 'Record cash payment'}
          </button>
        </aside>
      </form>}
  </section>;
}
