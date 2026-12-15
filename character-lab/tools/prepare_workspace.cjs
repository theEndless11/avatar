// Populate ignored working files. Never replace local edits or original audit sources.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'editable');
const output = path.join(root, 'output');
const manifest = require('../editable/scenes.json');
const files = Object.keys(manifest);
files.push('female-lab/mouth-audit.json');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const name of files) {
  if (!/^[\w-]+(?:\/[\w-]+)?\.(?:blend|json)$/.test(name)) throw Error('Bad manifest path');
  const file = path.join(source, name);
  if (manifest[name] && hash(file) !== manifest[name].portable_sha256)
    throw Error('Modified portable scene: ' + name);
}
for (const name of files) {
  const file = path.join(source, name), target = path.join(output, name);
  fs.mkdirSync(path.dirname(target), {recursive:true});
  try {
    fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
    console.log('Created', name);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    console.log(hash(file) === hash(target) ? 'Already prepared' : 'Preserved local version', name);
  }
}
