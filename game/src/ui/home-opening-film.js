export const HOME_OPENING_DURATION = 5000;

export function createHomeOpeningFilm() {
  const film = document.createElement('div');
  film.className = 'opening-film';
  film.setAttribute('aria-hidden', 'true');
  film.style.setProperty('--opening-duration', `${HOME_OPENING_DURATION}ms`);
  film.innerHTML = `
    <div class="landscape">
      <div class="snowfield"></div>
      <div class="atlas"></div>
      <div class="landing"></div>
    </div>
    <div class="folio">
      <i class="leaf leaf-west"></i>
      <i class="leaf leaf-east"></i>
    </div>
    <div class="route"></div>
    <div class="flight"><i></i></div>
    <div class="planet"></div>
    <div class="wordmark"></div>
  `;
  return film;
}
