const dhakaTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Dhaka',
});

export default function PaymentTime({ at, test, label = test ? 'Test completed' : 'Payment received' }) {
  if (!at) return null;
  return <time dateTime={at}>{label && label + ' '}{dhakaTime.format(new Date(at))} (Dhaka)</time>;
}
