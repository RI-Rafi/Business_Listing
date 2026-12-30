import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { methodLabel, money, PaidBadge, PaymentStatus } from '../../payments/PaymentSummary.jsx';
import PaymentTime from '../../payments/PaymentTime.jsx';
import { elapsed, timeLabel } from '../workTime.js';

export function SalaryStatus({ salary, showAmount = false }) {
  const { test, due, paid, onlineDue } = salary;
  // A completed sandbox receipt can show Paid while the employee is still owed cash. Keep the Sandbox only label.
  const sandbox = !test && due > 0 && !onlineDue;
  const complete = test ? test.paid : sandbox || (!due && paid > 0);
  const amount = test ? test.amount : due;
  return <>
    {complete ? <PaidBadge sandbox={sandbox} /> : <span className="payment-status is-unpaid">Not paid</span>}
    {showAmount && !complete && amount > 0 && <strong>{money(amount / 100)}</strong>}
    {(test || sandbox) && <small>{test ? 'Test balance' : 'Sandbox only'}</small>}
  </>;
}

function SalaryBalance({ person, month, onSaved }) {
  const [params] = useSearchParams();
  const { test, paid, due, onlineDue, onlineMode } = month.salary;
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const current = month.key === person.months[0].key;
  const running = current && (person.duty_kind || person.status === 'busy');
  const target = { businessId: person.business_id, workerId: person.user_id, month: month.key };
  const balance = test ? (test.paid ? 0 : test.amount) : due;
  // Pay salary opens SalaryCheckoutPage.jsx. Only submitting that page creates a payment attempt.
  const checkout = `/businesses/${person.business_id}/employees/${person.user_id}/salary/${month.key}/checkout`;
  const pending = month.payments.find(p => p.status === 'pending' &&
    (test ? p.id === test.paymentId : !p.custom_demo));
  const result = month.payments.find(p => p.id === params.get('paymentId'));
  const success = result && (test ? result.id === test.paymentId : !result.custom_demo)
    && ['paid', 'simulated'].includes(result.status);

  // PUT /api/payments/salary/test-balance → server/src/modules/service-people/salary.js → setTestBalance.
  // The amount is in poisha. database/migrations/024_salary_test_balances.sql stores the setting for this employee and month.
  async function saveBalance(value) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/payments/salary/test-balance', {
        method: 'PUT', body: JSON.stringify({ ...target, amount: value }),
      });
      setEditing(false);
      onSaved();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function checkPayment() {
    setBusy(true);
    setError('');
    try {
      // A pending salary uses the same SSLCommerz verification flow as orders, under the /salary route.
      const { status } = await apiRequest('/payments/salary/' + pending.id + '/check', { method: 'POST' });
      setNotice(status === 'pending' ? 'Still waiting for SSLCommerz. You can retry payment.' : '');
      onSaved();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <div className="salary-summary salary-balance">
    <div className="salary-due">
      <div><span>Current balance due</span><strong>{money(balance / 100)}</strong></div>
      <div className="salary-buttons">
        <div className="salary-state"><SalaryStatus salary={month.salary} /></div>
        {balance > 0 && !editing && !busy && <Link className="button" to={checkout}>
          {!test && !onlineDue ? 'Record cash' : 'Pay salary'}
        </Link>}
      </div>
    </div>
    <div className="salary-totals">
      <div><small>Time worked</small><strong>{elapsed(month.seconds)}</strong></div>
      <div><small>{current ? 'Earned so far' : 'Total earned'}</small><strong>{money(month.pay / 100)}</strong></div>
      <div><small>Cash paid</small><strong className={paid ? 'salary-paid' : undefined}>{money(paid / 100)}</strong></div>
    </div>
    {test && <small>{test.paid && 'Test payment ' + money(test.amount / 100) + ' · '}Calculated balance {money(due / 100)}</small>}
    {!test && due > 0 && !onlineDue && <small>Sandbox payment complete. Cash is still due.</small>}
    <div className="salary-foot">
      {running && <small className="salary-clock">On shift · Updated {timeLabel(person.as_of)}</small>}
      {!test && !month.pay && <small>{!month.seconds ? 'No time worked yet.' : 'No earnings at the recorded rates yet.'}</small>}
      {test && !editing && <button className="text-link" disabled={busy} onClick={() => saveBalance(null)}>Use calculated balance</button>}
      {onlineMode && person.id && !editing && <button className="text-link salary-custom" disabled={busy} onClick={() => {
        setAmount(test ? (test.amount / 100).toFixed(2) : '');
        setError('');
        setEditing(true);
      }}>Test custom amount</button>}
    </div>
    {editing && <form className="salary-test-form" onSubmit={event => {
      event.preventDefault();
      saveBalance(Math.round(Number(amount) * 100));
    }}>
      <label>Test amount (৳)
        <input type="number" inputMode="decimal" required min="0.01" max="500000" step="0.01"
          autoFocus placeholder="500.00" value={amount} disabled={busy} onChange={event => setAmount(event.target.value)} />
      </label>
      <button className="button button-small" disabled={busy}>Set balance</button>
      <button className="text-link" type="button" disabled={busy} onClick={() => setEditing(false)}>Close</button>
      <small>Sets the balance for this employee and month only. Actual wages stay unchanged.</small>
    </form>}
    {pending && <div className="salary-test-info">
      <small>Awaiting SSLCommerz · {money(pending.total)}</small>
      <button className="text-link" disabled={busy} onClick={checkPayment}>Check status</button>
    </div>}
    {success && !editing && <div className="salary-confirmation" role="status">
      {balance > 0 && <><PaymentStatus payment={result} /><strong>{money(result.total)} · {methodLabel(result)}</strong></>}
      <small>{result.status === 'paid'
        ? balance > 0 ? 'The remaining balance is for work since this payment.' : 'Cash recorded. Employee notified.'
        : 'Test receipt sent. No money was transferred.'}</small>
    </div>}
    {notice && <small role="status">{notice}</small>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

function Receipt({ payment, person, period }) {
  const dialog = useRef(null);
  const simulated = payment.status === 'simulated';
  return <>
    <button className="receipt-link" onClick={() => dialog.current.showModal()}>View receipt</button>
    {createPortal(<dialog ref={dialog} className="payment-panel salary-dialog salary-receipt" aria-label="Salary receipt">
      <div className="payment-actions">
        <h2>{simulated ? 'Test salary receipt' : 'Salary receipt'}</h2>
        <PaymentStatus payment={payment} />
      </div>
      <div className="receipt-amount">
        <strong>{money(payment.total)}</strong>
        <span>{methodLabel(payment)}</span>
        {simulated && <small>{payment.custom_demo ? 'Custom test amount.' : 'Test only.'} No wages were transferred.</small>}
      </div>
      <dl className="receipt-fields">
        <dt>Employee</dt><dd>{person.name}</dd>
        <dt>Business</dt><dd>{person.business}</dd>
        <dt>Pay period</dt><dd>{period}</dd>
        <dt>{simulated ? 'Test completed' : 'Payment received'}</dt>
        <dd><PaymentTime at={payment.paid_at} label="" /></dd>
        <dt>Reference</dt><dd className="payment-reference">{payment.id}</dd>
      </dl>
      <div className="work-actions">
        <button className="button button-small" onClick={() => window.print()}>Print receipt</button>
        <button className="category-tab" onClick={() => dialog.current.close()}>Close</button>
      </div>
    </dialog>, document.body)}
  </>;
}

export function SalaryPaymentRow({ payment, period, person, showBusiness = false }) {
  return <div className="salary-payment">
    <div>
      {showBusiness && <strong>{person.business} · {period}</strong>}
      <span>{methodLabel(payment)}</span>
      <small><PaymentTime at={payment.paid_at} test={payment.status === 'simulated'} /></small>
    </div>
    <strong>{money(payment.total)}</strong>
    <div className="salary-payment-actions">
      <PaymentStatus payment={payment} />
      {['paid', 'simulated'].includes(payment.status) && <Receipt payment={payment} person={person} period={period} />}
    </div>
  </div>;
}

export default function SalaryPayments({ month, period, person, onSaved }) {
  const payments = month.payments.filter(p => ['paid', 'simulated'].includes(p.status));
  return <>
    {month.salary && <SalaryBalance person={person} month={month} onSaved={onSaved} />}
    {payments.length > 0 && <div className="salary-history">
      <h3>{month.salary ? 'Payment history' : 'My salary receipts'}</h3>
      {payments.map(p => <SalaryPaymentRow key={p.id} payment={p} person={person} period={period} />)}
    </div>}
  </>;
}
