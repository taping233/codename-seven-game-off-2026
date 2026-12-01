// NAI 5 weather prints, shared by the index and the selected folio.
const planarWeather = import.meta.glob('../../assets/ui/slot-picker-weather/*.webp', {
  eager: true,
  import: 'default',
  query: '?url'
});
const weatherNames = ['sunny', 'partly-cloudy', 'rain', 'thunder', 'snow'];
const precipitationCounts = { 3: 52, 4: 66, 5: 48 };

export function slotWeatherHTML(slot, className = 'slot-weather-index') {
  const url = planarWeather[`../../assets/ui/slot-picker-weather/${weatherNames[slot - 1]}.webp`];
  return url ? `<img class="${className}" src="${url}" alt="" width="320" height="320" draggable="false">` : '';
}

export function slotPrecipitationHTML(slot) {
  const count = precipitationCounts[slot];
  if (!count) return '';
  const snow = slot === 5;
  const particles = Array.from({ length: count }, (_, index) => {
    // Spread depth and phase independently of the horizontal position.
    const depth = ((index * 31 + 13) % 89) / 88;
    const phase = ((index * 37 + 19) % 97) / 97;
    const across = ((index * 53 + 17) % 101) / 100;
    // Bias the near particles toward the exposed sky beside the folio.
    const x = index % 4 === 0 ? 22 + across * 93
      : snow ? 69 + across * 40 : 83 + across * (slot === 4 ? 57 : 42);
    const duration = snow ? 12 - depth * 5 : (slot === 4 ? 1.05 : 1.42) - depth * .36;
    return `<i class="slot-weather-particle" style="--weather-x:${x.toFixed(1)}%;--weather-y:${(phase * 100).toFixed(1)}%;--weather-depth:${depth.toFixed(3)};--weather-time:${duration.toFixed(2)}s;--weather-phase:${(-duration * phase).toFixed(2)}s"></i>`;
  });
  return `<span class="slot-precipitation" role="presentation">${particles.join('')}</span>`;
}

export function slotWeatherContactHTML(slot) {
  if (!precipitationCounts[slot]) return '';
  const snow = slot === 5;
  const contacts = Array.from({ length: slot === 4 ? 9 : 6 }, (_, index) => {
    const x = 61 + (index * 13) % 34;
    const duration = (snow ? 5.1 : slot === 4 ? 1.48 : 2.1) + index % 4 * .21;
    return `<i class="slot-weather-hit" style="--hit-x:${x}%;--hit-time:${duration.toFixed(2)}s;--hit-delay:${(-index * .47).toFixed(2)}s">${snow ? '' : '<b></b>'}</i>`;
  });
  return `<span class="slot-weather-contact" data-panel-weather="${weatherNames[slot - 1]}" role="presentation">${contacts.join('')}</span>`;
}
