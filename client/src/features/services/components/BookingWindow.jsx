export default function BookingWindow({ seconds = 60, onChange, disabled }) {
  return <label>Time to accept or reject bookings
    <select disabled={disabled} value={seconds} onChange={event => onChange(Number(event.target.value))}>
      <option value={30}>30 seconds</option>
      <option value={60}>1 minute</option>
      <option value={120}>2 minutes</option>
    </select>
  </label>;
}
