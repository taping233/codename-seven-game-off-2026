const clamp = value => Math.max(0, Math.min(1, value));

export const REEL_ZONE_WIDTH = 0.37;

export function createFishingReel(pattern = Math.random() * Math.PI * 2) {
  return { elapsed:0, fish:0.5, zone:0.35, progress:0.18, pattern };
}

export function advanceFishingReel(reel, seconds, held) {
  reel.elapsed += seconds;
  const t = reel.elapsed;
  const variation = Math.sin(t * 2.15 + reel.pattern) * 0.17 + Math.sin(t * 4.3 + 0.35) * 0.075;
  reel.fish = 0.5 + variation * Math.min(1, t * 1.4);
  reel.zone = Math.min(1 - REEL_ZONE_WIDTH, Math.max(0, reel.zone + seconds * (held ? 0.5 : -0.42)));
  const inside = reel.fish >= reel.zone && reel.fish <= reel.zone + REEL_ZONE_WIDTH;
  reel.progress = clamp(reel.progress + seconds * (inside ? 0.29 : -0.22));
  if (reel.progress >= 1) return 'caught';
  if (reel.progress <= 0 || t >= 13) return 'escaped';
  return inside ? 'inside' : 'outside';
}
