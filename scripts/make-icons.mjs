// An open book with a folded corner.
import sharp from 'sharp';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#4A2C1B"/><path fill="white" d="M5 7q6 0 10 3v15q-4-3-10-3z"/><path fill="#EDC68F" d="M17 10q4-3 10-3v15q-6 0-10 3z"/><path fill="#4A2C1B" d="M21 8v8l2-2 2 2V7z"/></svg>';
for (const size of [16, 32, 48, 128]) await sharp(Buffer.from(svg), { density: 600 }).resize(size, size).png().toFile(new URL(`../public/icon/${size}.png`, import.meta.url).pathname);
