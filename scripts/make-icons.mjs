// Draws the toolbar icon (a word with its meaning right under it) at every size Chrome asks for.
import sharp from 'sharp';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#9B1146"/><rect x="6" y="8" width="20" height="6" rx="1" fill="#FFFFFF"/><rect x="6" y="18" width="14" height="6" rx="1" fill="#FF9DBD"/></svg>';
for (const size of [16, 32, 48, 128]) await sharp(Buffer.from(svg), { density: 600 }).resize(size, size).png().toFile(new URL(`../public/icon/${size}.png`, import.meta.url).pathname);
