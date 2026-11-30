const stage = document.querySelector('.hero-stage');
const button = document.querySelector('.hero-play');
const base = new URL('.', import.meta.url);
async function start() {
  button.hidden = true;
  try {
    const room = stage.querySelector('.hero-room');
    const image = room.querySelector('img');
    room.querySelector('source').srcset = new URL('room-tall.webp', base).href;
    image.src = new URL('room.webp', base).href;
    const [viewer] = await Promise.all([import('./viewer.js?v=2'), image.decode()]);
    button.classList.remove('is-paused');
    button.title = 'Pause animation';
    button.setAttribute('aria-label',button.title);
    await viewer.run(stage, base);
  } catch (err) {
    console.warn('Showing the still view of the home.',err);
    button.hidden = true;
  }
}
if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) {
  button.title = 'Play animation';
  button.setAttribute('aria-label',button.title);
  button.classList.add('is-paused');
  button.hidden = false;
  button.onclick = start;
} else {
  const poster = stage.querySelector('.hero-poster img');
  poster.decode().catch(()=>{}).then(()=>requestAnimationFrame(()=>requestAnimationFrame(start)));
}
