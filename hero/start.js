const stage = document.querySelector('.hero-stage');
const button = document.querySelector('.hero-play');
const base = new URL('.', import.meta.url);

async function getFile(name, type) {
  const response = await fetch(new URL(name, base), {priority:'low'});
  if (!response.ok) throw new Error(name+' unavailable');
  return response[type]();
}
async function getImage(name) {
  const image = new Image();
  image.fetchPriority = 'low';
  image.src = new URL(name, base).href;
  await image.decode();
  return image;
}
async function openingAssets() {
  const room = stage.querySelector('.hero-room');
  const image = room.querySelector('img');
  image.fetchPriority = 'low';
  for (const source of room.querySelectorAll('source')) source.srcset = source.dataset.srcset;
  image.src = image.dataset.src;
  const [cameras, skinImage, depthImage, racingImage, opening] = await Promise.all([
    getFile('cameras.json','json'), getImage('resident.webp'), getImage('furniture-depth.png'),
    getImage('racing-first.webp'), getFile('opening-v1.bin.gz','arrayBuffer'), image.decode()
  ]);
  return {cameras,skinImage,depthImage,racingImage,opening};
}
async function start() {
  button.hidden = true;
  try {
    // The high-priority poster is already being fetched by the HTML parser.
    // Begin the renderer and its first-shot assets together, including the held controller.
    const ready = stage.querySelector('.hero-poster img').decode().catch(()=>{}).then(openingAssets);
    button.classList.remove('is-paused');
    button.title = 'Pause animation';
    button.setAttribute('aria-label',button.title);
    await Promise.all([ready, import('./viewer.js?v=5').then(viewer=>viewer.run(stage,base,ready))]);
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
  start();
}
