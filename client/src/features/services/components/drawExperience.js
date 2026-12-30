import qrcode from 'qrcode-generator';
import { elapsed } from '../workTime.js';
import { scoreLabel } from './ServiceRating.jsx';

// Paint the same local canvas for preview, download and native sharing.
// Only the public member URL goes into the QR, never a session or a receipt.
function drawProfileCode(ctx, url, x, y, size) {
  // qrcode-generator chooses the QR version automatically (0) and uses medium error correction (M).
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const count = qr.getModuleCount();
  // Reserve a white border of at least four modules on each side. Draw each module in whole pixels.
  const cell = Math.floor(size / (count + 8));
  const inset = Math.floor((size - count * cell) / 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#0b2242';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) ctx.fillRect(x + inset + col * cell, y + inset + row * cell, cell, cell);
    }
  }
}

export function drawExperience(canvas, { name, role, business, ratings, jobs, finishedSeconds, user_id }, url) {
  const ctx = canvas.getContext('2d');
  const white = '#ffffff';
  const mint = '#86f2d8';
  const ink = '#0b2445';
  const width = 1200;
  const font = (size, weight) => `${weight} ${size}px system-ui, sans-serif`;

  // Wrap long names, including names written without spaces.
  function lines(value, size, weight) {
    ctx.font = font(size, weight);
    const rows = [];
    let row = '';
    for (const word of value.trim().split(/\s+/)) {
      if (row && ctx.measureText(row + ' ' + word).width > 1060) {
        rows.push(row);
        row = '';
      }
      if (row) row += ' ';
      for (const char of word) {
        if (ctx.measureText(row + char).width > 1060) {
          rows.push(row);
          row = '';
        }
        row += char;
      }
    }
    return [...rows, row];
  }
  const title = lines(name, 88, 750);
  const specialty = lines(role, 55, 650);
  const shop = lines(business, 47, 500);
  // Extra lines increase the PNG height. Move the statistics and QR down by the same amount below.
  const extra = (title.length - 1) * 104 + (specialty.length - 1) * 68 + (shop.length - 1) * 60;
  canvas.width = width;
  canvas.height = 1200 + extra;

  function text(value, x, y, size, color = white, weight = 600, max = 1060) {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  }
  // Edit these canvas gradient stops to change both the on-screen artwork and the downloaded PNG.
  const bg = ctx.createLinearGradient(40, 460, 1150, 0);
  bg.addColorStop(0, ink);
  bg.addColorStop(0.65, '#123e60');
  bg.addColorStop(1, '#096c76');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.strokeStyle = '#aaf5ec22';
  ctx.lineWidth = 3;
  for (let r = 110; r < 510; r += 38) {
    ctx.beginPath();
    ctx.arc(1160, -45, r, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.fillStyle = mint;
  ctx.fill(new Path2D('M96 122 Q66 89 66 74 A30 30 0 1 1 126 74 Q126 89 96 122Z M96 86 A12 12 0 1 0 96 62 A12 12 0 1 0 96 86Z'), 'evenodd');
  text('Local Listing', 147, 97, 44, white, 750);
  text('SERVICE EXPERIENCE', 716, 95, 34, mint, 700, 414);

  let y = 141;
  title.forEach(row => text(row, 66, y += 104, 88, white, 750));
  y += 23;
  specialty.forEach(row => text(row, 70, y += 68, 55, mint, 650));
  shop.forEach(row => text(row, 70, y += 60, 47, '#deefff', 500));

  ctx.translate(0, extra);
  ctx.fillStyle = '#ffffff24';
  for (const line of [468, 665]) ctx.fillRect(70, line, 1060, 2);
  text('★', 67, 592, 82, '#ffc85c');
  // This score covers one business. The linked /people/:id profile combines ratings across businesses.
  text(scoreLabel(ratings), 166, 591, ratings.count ? 73 : 55, white, 700, 490);
  text('Customer rating', 710, 550, 41, white, 650, 420);
  text(ratings.count + (ratings.count === 1 ? ' rating' : ' ratings'), 710, 604, 37, mint, 500);
  text(String(jobs), 70, 782, 69, white, 700, 450);
  text('Completed services', 70, 845, 41, mint, 500);
  text(elapsed(finishedSeconds), 606, 782, 68, white, 700, 524);
  text('Time worked', 606, 845, 41, mint, 500);

  ctx.fillStyle = '#edf8f9';
  ctx.fillRect(0, 925, width, 275);
  text('View my public profile', 70, 1018, 52, ink, 750, 795);
  text('LOCAL LISTING ID', 70, 1090, 30, '#156658', 700);
  text(user_id, 70, 1146, 36, ink, 500, 790);
  // The last three arguments are the left edge, top edge and square size in canvas pixels.
  drawProfileCode(ctx, url, 902, 939, 247);
}
