'use strict';

// Run with: npx --no-install electron scripts/generate-dev-icon.js
// Draws the development app's icon from the installed app's icon: the same
// box, on orange instead of black, with a DEV band. Reads build/icon.png and
// writes only assets/dev/.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, BrowserWindow, nativeImage } = require('electron');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'assets', 'dev');
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-dev-icon-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();

// Runs in the page. Small sizes are drawn without the letters, which would only
// blur there: the orange field and the dark foot carry the difference.
function draw(source, size) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = reject;
    image.onload = () => {
      const art = new OffscreenCanvas(1024, 1024).getContext('2d');
      art.drawImage(image, 0, 0, 1024, 1024);
      const pixels = art.getImageData(0, 0, 1024, 1024);
      const orange = [255, 106, 0];
      for (let at = 0; at < pixels.data.length; at += 4) {
        const light = (pixels.data[at] + pixels.data[at + 1] + pixels.data[at + 2]) / 3;
        const mix = Math.min(1, Math.max(0, (light - 40) / 180));
        for (let channel = 0; channel < 3; channel += 1) {
          pixels.data[at + channel] = Math.round(orange[channel] + (255 - orange[channel]) * mix);
        }
      }
      art.putImageData(pixels, 0, 0);

      const master = new OffscreenCanvas(1024, 1024);
      const context = master.getContext('2d');
      context.fillStyle = `rgb(${orange.join(',')})`;
      context.fillRect(0, 0, 1024, 1024);
      // The box moves up and shrinks to leave the foot to the DEV band.
      context.drawImage(art.canvas, 107, -55, 810, 810);
      context.fillStyle = '#141414';
      context.fillRect(0, 672, 1024, 352);
      if (size >= 32) {
        context.fillStyle = '#ffffff';
        context.font = '900 300px "Arial Black", "Helvetica Neue", Arial, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'alphabetic';
        const metrics = context.measureText('DEV');
        context.fillText('DEV', 512, 848 + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2);
      }

      // Halving steps keep edges clean when shrinking this far.
      let current = master;
      while (current.width / 2 >= size) {
        const half = new OffscreenCanvas(current.width / 2, current.height / 2);
        half.getContext('2d').drawImage(current, 0, 0, half.width, half.height);
        current = half;
      }
      const result = document.createElement('canvas');
      result.width = result.height = size;
      const target = result.getContext('2d');
      target.imageSmoothingQuality = 'high';
      target.drawImage(current, 0, 0, size, size);
      resolve(result.toDataURL('image/png').split(',')[1]);
    };
    image.src = source;
  });
}

function icoFile(images) {
  const directory = Buffer.alloc(6 + 16 * sizes.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  let offset = directory.length;
  sizes.forEach((size, index) => {
    const entry = 6 + index * 16;
    directory[entry] = directory[entry + 1] = size === 256 ? 0 : size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(images[index].length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += images[index].length;
  });
  return Buffer.concat([directory, ...images]);
}

async function run() {
  const window = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  try {
    await window.loadURL('data:text/html,<html><body></body></html>');
    const source = `data:image/png;base64,${fs.readFileSync(path.join(root, 'build', 'icon.png')).toString('base64')}`;
    const render = async size => Buffer.from(await window.webContents.executeJavaScript(
      `(${draw})(${JSON.stringify(source)}, ${size})`), 'base64');
    const master = await render(1024);
    const images = [];
    for (const size of sizes) images.push(await render(size));
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, 'icon.png'), master);
    fs.writeFileSync(path.join(output, 'icon.ico'), icoFile(images));
    assert.deepEqual(nativeImage.createFromBuffer(master).getSize(), { width: 1024, height: 1024 });
    console.log(`Wrote ${output}: icon.png 1024; icon.ico ${sizes.join(', ')}.`);
  } finally {
    window.destroy();
  }
}

app.on('quit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
const deadline = setTimeout(() => app.exit(1), 30_000);
app.whenReady().then(run).then(() => {
  clearTimeout(deadline);
  app.quit();
}, error => {
  console.error(error.stack);
  app.exit(1);
});
