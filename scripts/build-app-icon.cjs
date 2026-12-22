const fs = require('fs')
const path = require('path')
const sharp = require('sharp')
const pngToIco = require('png-to-ico').default

const root = path.join(__dirname, '..')
const svgPath = path.join(root, 'public', 'devology-mark.svg')
const outIco = path.join(root, 'public', 'devology-app.ico')
const outFavicon = path.join(root, 'public', 'favicon.ico')
const outPng = path.join(root, 'public', 'devology-app.png')
const sizes = [16, 32, 48, 64, 128, 256]

async function main() {
  const svg = fs.readFileSync(svgPath)
  const pngBuffers = []
  for (const size of sizes) {
    pngBuffers.push(
      await sharp(svg, { density: 384 })
        .resize(size, size)
        .png()
        .toBuffer(),
    )
  }
  const ico = await pngToIco(pngBuffers)
  fs.writeFileSync(outIco, ico)
  fs.writeFileSync(outFavicon, ico)
  const png256 = await sharp(svg, { density: 384 }).resize(512, 512).png().toBuffer()
  fs.writeFileSync(outPng, png256)
  console.log('Wrote', outIco, outPng)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})