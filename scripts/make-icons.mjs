// Draws the toolbar icon (an open page with one marked line) at every size Chrome asks for.
import sharp from 'sharp';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="2" width="26" height="28" rx="3" fill="#F8F5EE" stroke="#26241F" stroke-width="2"/><path d="M8 9h16M8 23h11" stroke="#26241F" stroke-width="2.5"/><path d="M8 16h16" stroke="#A0442C" stroke-width="5"/></svg>`;
for (const size of [16, 32, 48, 128]) await sharp(Buffer.from(svg), { density: 600 }).resize(size, size).png().toFile(new URL(`../public/icon/${size}.png`, import.meta.url).pathname);
