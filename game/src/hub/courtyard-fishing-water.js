const pi = Math.PI;
const step = value => Math.max(0, Math.min(1, value));
const lerp = (from, to, amount) => from + (to - from) * amount;

function drawLine(ctx, origin, x, y, tension, scale) {
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.quadraticCurveTo(lerp(origin.x, x, 0.56), lerp(origin.y, y, 0.56) + tension * scale, x, y);
  ctx.lineWidth = 3.2 * scale;
  ctx.strokeStyle = '#192a2abb';
  ctx.stroke();
  ctx.lineWidth = 1.25 * scale;
  ctx.strokeStyle = '#fcf2d6df';
  ctx.stroke();
}

function floatMarker(ctx, x, y, angle, scale, opacity = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.globalAlpha = opacity;
  ctx.fillStyle = '#e4be89';
  ctx.fillRect(-1.5, -34, 3, 15);
  ctx.beginPath();
  ctx.ellipse(0, -12, 9, 16, 0, 0, pi * 2);
  ctx.fillStyle = '#872d25';
  ctx.fill();
  ctx.strokeStyle = '#fff3da';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.clip();
  ctx.fillStyle = '#ff8156';
  ctx.fillRect(-10, -26, 20, 13);
  ctx.fillStyle = '#fff1cb';
  ctx.fillRect(-10, -7, 20, 8);
  ctx.fillStyle = '#fff6dbbc';
  ctx.fillRect(-6, -22, 3, 14);
  ctx.restore();
}

function fishShape(ctx, x, y, scale, angle, tail, aboveWater) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.fillStyle = aboveWater ? '#d98963' : '#142f36b8';
  ctx.beginPath();
  ctx.moveTo(-15, 0);
  ctx.quadraticCurveTo(-33, -4 + tail, -38, -14 + tail);
  ctx.quadraticCurveTo(-35, 0, -38, 13 + tail);
  ctx.quadraticCurveTo(-23, 5, -15, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-22, 1);
  ctx.bezierCurveTo(-10, -17, 14, -17, 27, -4);
  ctx.bezierCurveTo(34, 8, 8, 17, -22, 1);
  ctx.fill();
  if (aboveWater) {
    ctx.strokeStyle = '#fcdbab';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffdfaf';
    ctx.beginPath();
    ctx.ellipse(1, -5, 12, 4, -0.06, 0, pi * 2);
    ctx.fill();
    ctx.fillStyle = '#243039';
    ctx.beginPath();
    ctx.arc(19, -3, 2, 0, pi * 2);
    ctx.fill();
  }
  ctx.restore();
}

function splash(ctx, x, y, elapsed, power, scale) {
  if (elapsed < 0 || elapsed > 1.3) return;
  for (let ring = 0; ring < 3; ring++) {
    const age = elapsed - ring * 0.095;
    if (age < 0 || age > 1) continue;
    const radius = (12 + age * 75) * power * scale;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * 0.34, 0, 0, 2 * pi);
    ctx.strokeStyle = `rgba(231, 248, 244, ${(1 - age) * 0.77})`;
    ctx.lineWidth = (2.5 - age) * scale;
    ctx.stroke();
  }
  const dropTime = elapsed * 1.48;
  if (dropTime > 1) return;
  ctx.save();
  ctx.fillStyle = '#e7faf4';
  ctx.globalAlpha = (1 - dropTime) * 0.95;
  for (let i = 0; i < 15; i++) {
    const lateral = Math.cos(i * 2.399) * (37 + (i % 4) * 11);
    const height = 32 + (i % 5) * 9;
    const dx = lateral * dropTime * power * scale;
    const dy = (-Math.sin(dropTime * pi) * height + (i % 3 - 1) * 12 * dropTime) * power * scale;
    ctx.beginPath();
    ctx.ellipse(x + dx, y + dy, (2 + i % 3) * scale, (3 + i % 3) * scale, lateral * 0.014, 0, pi * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createFishingWater(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  let width = 0, height = 0;
  const resize = () => {
    const nextWidth = canvas.clientWidth, nextHeight = canvas.clientHeight;
    if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
    width = nextWidth;
    height = nextHeight;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  };

  return (phase, elapsed, reel, approach, reduced) => {
    resize();
    ctx.clearRect(0, 0, width, height);
    if (phase === 'idle') return;
    const scale = Math.max(0.75, Math.min(1.5, width / 750, height / 330));
    const origin = { x:width * 0.96, y:height * 0.86 };
    const landing = { x:width * 0.47, y:height * 0.58 };
    const t = reduced ? 0.3 : elapsed;
    if (phase === 'landed') {
      const lift = step(t / 0.72);
      splash(ctx, landing.x, landing.y, t, 1.55, scale);
      const x = lerp(landing.x, origin.x, lift * 0.71);
      const y = landing.y - Math.sin(lift * pi * 0.86) * 120 * scale;
      if (lift < 1) {
        drawLine(ctx, origin, x, y, -22, scale);
        fishShape(ctx, x, y, 1.05 * scale, -0.9 + lift * 2.1, Math.sin(t * 40) * 7, true);
      }
      return;
    }
    if (phase === 'escaped') {
      splash(ctx, landing.x, landing.y, t, 1.05, scale);
      if (t < 0.55) fishShape(ctx, landing.x - t * 260 * scale, landing.y + 24 * scale, scale, pi - 0.2, Math.sin(t * 38) * 9, false);
      return;
    }

    const cast = phase === 'waiting' && !reduced ? step(t / 0.68) : 1;
    const tug = phase === 'reel' ? (reel.fish - 0.5) * 270 : 0;
    const x = lerp(origin.x, landing.x, cast) + tug * scale;
    const y = lerp(origin.y, landing.y, cast) - Math.sin(cast * pi) * 135 * scale;
    const bite = phase === 'bite' ? 13 + (reduced ? 0 : Math.sin(t * 12) * 6) : 0;
    const bob = reduced ? 0 : Math.sin(t * 5) * 2;
    if (phase === 'waiting' && cast === 1) {
      const near = step(approach);
      fishShape(ctx, x - (1 - near) * 145 * scale, y + (20 + (1 - near) * 22) * scale,
        scale * (0.72 + near * 0.29), -0.13, Math.sin(t * 16) * 7, false);
      splash(ctx, x, y, t - 0.68, 0.8, scale);
    }
    if (phase === 'bite' || phase === 'reel') {
      const tilt = tug < 0 ? pi + 0.19 : -0.17;
      fishShape(ctx, x - 18 * scale, y + 15 * scale, scale, tilt, Math.sin(t * 28) * 10, false);
      splash(ctx, x, y, reduced ? 0.32 : t % (phase === 'bite' ? 0.91 : 0.72), phase === 'bite' ? 1.22 : 0.92, scale);
    }
    drawLine(ctx, origin, x, y + (bite + bob) * scale, phase === 'reel' ? 2 : phase === 'bite' ? 8 : 36 * cast, scale);
    floatMarker(ctx, x, y + (bite + bob) * scale, tug * 0.01 - 0.12, scale, phase === 'bite' ? 0.64 : 1);
  };
}
