const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const output = path.join(__dirname, 'output/female-lab');
const buffer = fs.readFileSync(path.join(output, 'female-lab.glb'));
assert.equal(buffer.toString('utf8', 0, 4), 'glTF');
const jsonLength = buffer.readUInt32LE(12);
const document = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength));
const binary = buffer.subarray(28 + jsonLength);
// Historical reports identify the original .blend. Portable scenes only
// differ in their path fields. Require an exact match to the shipped copy
// before using its recorded source identity for the archived reports.
let auditSourceHash;
if (!process.argv.includes('--viewer-only')) {
  const file = path.join(output, 'female-lab.blend');
  if (!fs.existsSync(file)) throw Error('Run node character-lab/tools/prepare_workspace.cjs first, or pass --viewer-only.');
  auditSourceHash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (process.argv.includes('--archived-audit')) {
    const entry = require('./editable/scenes.json')['female-lab/female-lab.blend'];
    assert.equal(auditSourceHash, entry.portable_sha256, 'Working scene differs from the published portable copy');
    auditSourceHash = entry.original_sha256;
    console.log('Checking archived reports against the original source hash mapped from the verified portable scene.');
  }
}
if (!process.argv.includes('--viewer-only')) {
  const conversation = JSON.parse(fs.readFileSync(path.join(output, 'conversational-mouth-validation.json')));
  assert.equal(conversation.model_sha256, crypto.createHash('sha256').update(buffer).digest('hex'));
  assert.equal(conversation.blend_sha256, auditSourceHash);
  assert.equal(conversation.frames, 440);
  assert.equal(conversation.unchanged, true);
  assert.deepEqual(conversation.failed_frames, []);
  assert.ok(Object.values(conversation.maximum_added_pairs).every(value => value === 0));
  for (const [name, hash] of Object.entries(conversation.input_sha256)) {
    assert.equal(hash, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, name))).digest('hex'), `Conversation audit is stale: ${name}`);
  }
  const upperLip = JSON.parse(fs.readFileSync(path.join(output, 'upper-lip-validation.json')));
  assert.equal(upperLip.model_sha256, crypto.createHash('sha256').update(buffer).digest('hex'), 'Upper-lip audit is stale');
  assert.equal(upperLip.blend_sha256, auditSourceHash);
  assert.equal(upperLip.unchanged, true);
  assert.ok(upperLip.changed_vertices > 0 && upperLip.frames >= 457);
  assert.deepEqual(upperLip.failed_frames, []);
  for (const [name, hash] of Object.entries(upperLip.input_sha256)) {
    assert.equal(hash, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, name))).digest('hex'), `Upper-lip audit input is stale: ${name}`);
  }
  const exposure = JSON.parse(fs.readFileSync(path.join(output, 'labiodental-exposure.json')));
  assert.equal(exposure.model_sha256, crypto.createHash('sha256').update(buffer).digest('hex'));
  assert.equal(exposure.blend_sha256, auditSourceHash);
  assert.equal(exposure.unchanged, true);
  assert.ok(exposure.views.coupled.mouth > exposure.views.baseline.mouth, 'F/V upper tooth exposure regressed');
  for (const [name, hash] of Object.entries(exposure.input_sha256)) {
    assert.equal(hash, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, name))).digest('hex'), `Exposure audit is stale: ${name}`);
  }
  const lipCorrectives = JSON.parse(fs.readFileSync(path.join(output, 'lip-corrective-validation.json')));
  assert.equal(lipCorrectives.model_sha256, crypto.createHash('sha256').update(buffer).digest('hex'));
  assert.equal(lipCorrectives.blend_sha256, auditSourceHash);
  assert.equal(lipCorrectives.frames, 440);
  assert.equal(lipCorrectives.unchanged, true);
  assert.deepEqual(lipCorrectives.failed_frames, []);
  for (const [name, hash] of Object.entries(lipCorrectives.input_sha256)) {
    assert.equal(hash, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, name))).digest('hex'), `Lip contact audit is stale: ${name}`);
  }
}
assert.equal(document.skins.length, 1);
assert.equal(document.skins[0].joints.length, 163);
assert.equal(document.animations.length, 7);
for (const name of ['Female_UpperTeeth', 'Female_LowerTeeth', 'Female_Tongue', 'Female_Brows', 'Female_Hair']) {
  assert.ok(document.nodes.some(node => node.name === name), `Missing attachment: ${name}`);
}
const surface = document.meshes.find(mesh => mesh.name === 'Female_Surface');
const tongueSurface = document.meshes.find(mesh => mesh.name === 'Female_Tongue');
assert.deepEqual(tongueSurface.extras.targetNames, ['TongueLift', 'TongueRetract', 'TongueLower']);
assert.ok(tongueSurface.primitives.every(primitive => primitive.targets.length === 3));
if (!process.argv.includes('--viewer-only')) {
  const mouthAudit = JSON.parse(fs.readFileSync(path.join(output, 'mouth-audit.json')));
  const tongueFit = JSON.parse(fs.readFileSync(path.join(output, 'tongue-fit-validation.json')));
  const gumFit = JSON.parse(fs.readFileSync(path.join(output, 'gum-contact-validation.json')));
  assert.equal(gumFit.blend_sha256, auditSourceHash);
  assert.equal(gumFit.model_sha256, crypto.createHash('sha256').update(buffer).digest('hex'));
  assert.equal(gumFit.frames, 440);
  assert.equal(gumFit.unchanged, true);
  assert.deepEqual(gumFit.failed_frames, []);
  assert.equal(gumFit.max_new_body_pairs, 0);
  assert.equal(gumFit.max_new_self_pairs, 0);
  assert.equal(gumFit.max_tongue_pairs, 0);
  assert.ok(gumFit.max_displacement_metres > .003 && gumFit.max_displacement_metres <= .004001);
  assert.equal(tongueFit.blend_sha256, auditSourceHash, 'Tongue-fit validation is stale');
  assert.equal(tongueFit.built_fit.fit_width_scale, .85);
  assert.equal(tongueFit.built_fit.fit_retraction_metres, .004);
  assert.equal(tongueFit.built_fit.surface_groove_metres, .0008);
  assert.ok(tongueFit.built_fit.surface_max_displacement_metres > .0005 && tongueFit.built_fit.surface_max_displacement_metres < .001);
  assert.equal(tongueFit.unchanged, true);
  assert.equal(tongueFit.speech_sequence.model_sha256, crypto.createHash('sha256').update(buffer).digest('hex'));
  assert.equal(tongueFit.speech_sequence.frames, 440);
  assert.deepEqual(tongueFit.speech_sequence.failed_times, []);
  for (const name of ['preview/female-performance.js', 'preview/facial-coupling.js', 'preview/articulation-speech.js', 'preview/female-articulation-speech.js', 'output/speech-sample.json']) {
    assert.equal(tongueFit.speech_sequence.input_sha256[name], crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, name))).digest('hex'), `Speech geometry audit is stale: ${name}`);
  }
  assert.equal(Object.keys(tongueFit.results[0].poses).length, 22);
  for (const pose of Object.values(tongueFit.results[0].poses)) {
    assert.equal(pose.Female_UpperTeeth.crown_pairs, 0);
    assert.equal(pose.Female_LowerTeeth.crown_pairs, 0);
    assert.equal(pose.Female_LowerTeeth.all_pairs, 0);
    assert.equal(pose.nonadjacent_self_pairs, 0);
  }
  assert.ok(mouthAudit.closure.seal_1_pair_distance < .0001, 'Center lip closure has a depth/height gap');
  assert.equal(mouthAudit.read_only_verification.sha256_after, auditSourceHash, 'Mouth audit is stale');
}
assert.ok(surface.extras.targetNames.includes('BlinkL'));
assert.ok(surface.extras.targetNames.includes('Smile'));
assert.ok(surface.extras.targetNames.includes('UpperLipRaise'));
for (const name of ['CheekRaiseL', 'CheekRaiseR', 'LidTightenL', 'LidTightenR', 'JawCheekCorrective']) assert.ok(surface.extras.targetNames.includes(name));
assert.ok(surface.primitives.every(primitive => primitive.targets.length === 17));
for (const name of ['Female_Brows', 'Female_Hair']) {
  assert.equal(document.materials.find(material => material.name === name).alphaMode, 'MASK');
}
const captureReport = JSON.parse(fs.readFileSync(path.join(output, 'captured-motion3.json')));
assert.equal(captureReport.targetSha256, crypto.createHash('sha256').update(buffer).digest('hex'), 'Rebuild capture after rebuilding the female GLB');
assert.equal(captureReport.tracks.length, 16);
assert.ok(captureReport.twistDistribution.maximumWristPositionErrorMetres < 1e-5);
assert.ok(captureReport.twistDistribution.maximumWristAngleErrorDegrees < .001);
assert.ok(captureReport.twistDistribution.maximumTransferredDegrees > 1);
for (const side of ['L', 'R']) for (const part of ['upperarm', 'lowerarm']) {
  assert.ok(captureReport.tracks.some(track => track.target === `${part}02.${side}`));
}
const dimensions = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function accessor(index) {
  const info = document.accessors[index];
  const view = document.bufferViews[info.bufferView];
  const bytes = { 5126: 4, 5123: 2, 5121: 1 }[info.componentType];
  assert.ok(bytes);
  const components = dimensions[info.type];
  const values = Array.from({ length: info.count }, (_, row) => Array.from({ length: components }, (_, column) => {
    if (!view) return 0;
    const offset = (view.byteOffset || 0) + (info.byteOffset || 0) + row * (view.byteStride || components * bytes) + column * bytes;
    return info.componentType === 5126 ? binary.readFloatLE(offset) : bytes === 2 ? binary.readUInt16LE(offset) : binary.readUInt8(offset);
  }));
  if (info.sparse) {
    const sparse = info.sparse;
    const indicesView = document.bufferViews[sparse.indices.bufferView];
    const valuesView = document.bufferViews[sparse.values.bufferView];
    const indexBytes = { 5121: 1, 5123: 2, 5125: 4 }[sparse.indices.componentType];
    assert.ok(indexBytes);
    assert.equal(info.componentType, 5126);
    for (let row = 0; row < sparse.count; row++) {
      const offset = (indicesView.byteOffset || 0) + (sparse.indices.byteOffset || 0) + row * indexBytes;
      const index = binary.readUIntLE(offset, indexBytes);
      assert.ok(index < info.count);
      for (let column = 0; column < components; column++) {
        values[index][column] = binary.readFloatLE((valuesView.byteOffset || 0) + (sparse.values.byteOffset || 0) + (row * components + column) * bytes);
      }
    }
  }
  return values;
}
let vertices = 0;
for (const primitive of tongueSurface.primitives) {
  const lowered = accessor(primitive.targets[tongueSurface.extras.targetNames.indexOf('TongueLower')].POSITION);
  assert.ok(lowered.every(point => Math.abs(point[0]) < 1e-7 && point[1] <= 1e-7 && point[1] >= -.003001 && Math.abs(point[2]) < 1e-7));
  assert.ok(lowered.some(point => point[1] < -.0029), 'Tongue lowering shape is missing');
  const basis = accessor(primitive.attributes.POSITION);
  for (const name of ['TongueLift', 'TongueRetract']) {
    const delta = accessor(primitive.targets[tongueSurface.extras.targetNames.indexOf(name)].POSITION);
    assert.ok(delta.some(point => Math.abs(point[0]) > .0001), `${name} lost its transverse taper`);
    assert.ok(delta.every((point, index) => point[0] * basis[index][0] <= 1e-9), `${name} widens the tongue`);
    assert.ok(delta.every(point => Math.abs(point[0]) < .0015), `${name} taper is excessive`);
    if (name === 'TongueRetract') {
      assert.ok(delta.some(point => point[1] < -.0004), 'Tongue retraction lost its downward curl');
      assert.ok(delta.every(point => point[1] <= 1e-7 && point[1] >= -.000501));
    }
  }
}
for (const name of ['LipPucker', 'LipStretch']) {
  const vertical = surface.primitives.flatMap(primitive => accessor(primitive.targets[surface.extras.targetNames.indexOf(name)].POSITION).map(point => point[1]));
  assert.ok(vertical.some(value => value > .00001) && vertical.some(value => value < -.00001), `${name} lacks opposing lip compression`);
  assert.ok(vertical.every(value => Math.abs(value) <= .000801), `${name} compression exceeds its safety cap`);
}
for (const name of ['Female_UpperTeeth', 'Female_LowerTeeth', 'Female_Tongue']) {
  const mesh = document.meshes.find(item => item.name === name);
  for (const primitive of mesh.primitives) {
    const material = document.materials[primitive.material];
    if (material.name === 'Female enamel') {
      assert.ok(name !== 'Female_Tongue');
      assert.ok(Math.abs(material.pbrMetallicRoughness.roughnessFactor - .24) < 1e-6);
      assert.equal(material.pbrMetallicRoughness.metallicFactor, 0);
      assert.ok(material.pbrMetallicRoughness.baseColorFactor[0] > material.pbrMetallicRoughness.baseColorFactor[2]);
      assert.ok(material.extensions.KHR_materials_clearcoat.clearcoatFactor > 0);
    } else {
      assert.ok(material.pbrMetallicRoughness.baseColorTexture, `${name} lost its tissue texture`);
    }
    assert.ok(primitive.attributes.COLOR_0 !== undefined, `${name} lost mouth depth shading`);
    const colors = accessor(primitive.attributes.COLOR_0);
    assert.ok(colors.flat().every(Number.isFinite));
    assert.ok(Math.min(...colors.map(color => color[0])) < Math.max(...colors.map(color => color[0])), `${name} has flat depth shading`);
  }
}
for (const name of ['Female_UpperTeeth', 'Female_LowerTeeth']) {
  const mesh = document.meshes.find(item => item.name === name);
  assert.equal(mesh.primitives.length, 2, `${name} must separate enamel and gum shading`);
  assert.equal(mesh.primitives.filter(primitive => document.materials[primitive.material].name === 'Female enamel').length, 1);
}
for (const name of ['CheekRaiseL', 'CheekRaiseR', 'LidTightenL', 'LidTightenR', 'JawCheekCorrective', 'UpperInnerLip', 'LowerLipRoll', 'LipFunnel']) {
  const index = surface.extras.targetNames.indexOf(name);
  const lengths = surface.primitives.flatMap(primitive => accessor(primitive.targets[index].POSITION).map(point => Math.hypot(...point)));
  assert.ok(lengths.every(Number.isFinite), `${name} has non-finite displacements`);
  const maximum = Math.max(...lengths);
  assert.ok(maximum > .00001 && maximum < .005, `${name} has empty or excessive deformation: ${maximum}`);
}
for (const mesh of document.meshes) for (const primitive of mesh.primitives) {
  const weights = accessor(primitive.attributes.WEIGHTS_0);
  const joints = accessor(primitive.attributes.JOINTS_0);
  vertices += weights.length;
  weights.forEach(row => {
    assert.ok(row.every(value => Number.isFinite(value) && value >= 0));
    assert.ok(Math.abs(row.reduce((total, value) => total + value, 0) - 1) < 1e-5);
  });
  assert.ok(joints.flat().every(value => value < 163));
  assert.ok(accessor(primitive.attributes.POSITION).flat().every(Number.isFinite));
}
assert.ok(accessor(document.skins[0].inverseBindMatrices).flat().every(Number.isFinite));
for (const animation of document.animations) {
  assert.ok(animation.channels.length > 0);
  for (const sampler of animation.samplers) {
    assert.ok(accessor(sampler.output).flat().every(Number.isFinite));
  }
}
console.log(`GLB checks passed: 163 joints, 7 clips, ${vertices} exported vertices; normalized finite weights.`);
if (!process.argv.includes('--browser') && !process.argv.includes('--mouth-only')) process.exit(0);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'female-rig-check-'));
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs')], { windowsHide: true, stdio: 'ignore' });
let browser, socket;
async function main() {
  browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port;
  for (let attempt = 0; attempt < 100 && !port; attempt++) {
    await delay(100);
    try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]); }
    catch (error) { if (!['EBUSY','ENOENT'].includes(error.code)) throw error; }
  }
  assert.ok(port, 'Chrome debugging port unavailable');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map(), errors = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if(message.method==='Runtime.consoleAPICalled'&&message.params.type==='error'){
      const description=message.params.args.map(v=>v.value||v.description).join(' ');
      if(/THREE.WebGLProgram|shader error/i.test(description))errors.push({exception:{description:description.slice(0,900)}});
    }
    const task = pending.get(message.id);
    if (task) {
      clearTimeout(task.timer); pending.delete(message.id);
      if (message.error) task.reject(new Error(JSON.stringify(message.error))); else task.resolve(message.result);
    }
  };
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 45000);
      pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    assert.ok(!response.exceptionDetails, JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  await command('Runtime.enable');
  async function waitFor(expression,attempts=100) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (await evaluate(expression)) return;
      await delay(100);
    }
    assert.fail(`Timed out: ${expression}`);
  }
  await command('Page.enable');
  await command('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1050, deviceScaleFactor: 1, mobile: false });
  const query=new URLSearchParams();
  if(process.argv.includes('--collar')){
    await command('Emulation.setDeviceMetricsOverride',{width:1100,height:760,deviceScaleFactor:1,mobile:false});
    await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/body-lab.html?combined=1&world&location=harbor&smooth'});
    await waitFor('window.bodyLab?.world && document.getElementById("combined-kit").length>4',250);
    await evaluate(`window.lab=bodyLab;
      const update=lab.world.update;
      lab.world.update=(...args)=>{update(...args);lab.world.actor.rotation.y=0;};
      window.look=(style,angle)=>{
        const kit=document.getElementById("combined-kit");
        kit.value=style;kit.onchange({target:kit});
        lab.orbit.target.set(0,1.46,.04);
        lab.camera.position.set(.83*Math.sin(angle),1.59,.04+.83*Math.cos(angle));
        lab.orbit.update();
        return lab.model.getObjectByName('Folded collar')?.visible;
      };true`);
    const snap=async name=>{
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      const image=await command('Page.captureScreenshot',{format:'png',clip:{x:110,y:85,width:560,height:480,scale:1}});
      fs.writeFileSync(path.join(output,'collar-'+name+'.png'),Buffer.from(image.data,'base64'));
      if(errors.length)throw Error(errors[0].exception?.description);
    };
    for(const [name,style,angle] of [['front','Mayfair navy',0],['side','Mayfair navy',1.17],['back','Mayfair navy',2.7],['bow','Midnight tuxedo',.24],['knit','Breton knit',0],['polo','Riviera polo',-.4],['bomber','Tobacco bomber',0],['turn','Graphite double-breasted',-.46]]){
      assert.ok(await evaluate('look("'+style+'",'+angle+')'));
      if(name==='turn')await evaluate('lab.world.command("shake head");true');
      await snap(name);
      if(name==='side'&&process.argv.includes('--quick'))break;
    }
    await evaluate('look("Mayfair navy",0);lab.world.command("nod");true');
    await delay(360);await snap('nod');
    await evaluate('lab.world.command("describe the view");true');
    await waitFor('lab.world.speaking?.pose.jaw>.06');
    await snap('talk');
    return;
  }
  if(process.argv.includes('--locations')){
    for(const [lab,url] of [['bodyLab','body-lab.html?combined=1&world'],['femaleLab','female-lab.html?chat&world']]){
      await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/'+url+'&location=harbor&smooth'});
      await waitFor('window.'+lab+'?.world && '+(lab==='bodyLab'?'document.querySelector("#combined-kit").length>4':'true'),320);
      await evaluate('window.lab=window.'+lab+';window.pick=(id,v)=>{let e=document.getElementById(id);e.value=v;e.onchange({target:e})};true');
      const snap=async name=>{
        await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
        const image=await command('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(output,lab+'-'+name+'.png'),Buffer.from(image.data,'base64'));
        if(errors.length)throw Error(errors[0].exception?.description);
      };
      await snap('harbor');
      await evaluate('pick("framing","portrait");true');
      await snap('detail');
      await evaluate('document.getElementById("describe").click();true');
      await waitFor('lab.world.speaking && document.getElementById("caption").textContent.includes("Meridian") && lab.world.speaking.pose.jaw>.03',130);
      await snap('speaking');
      await evaluate('lab.world.command("stop");true');
      await evaluate('pick("framing","talk");true');
      await snap('portrait');
      await evaluate('pick("framing","follow");lab.world.command("wave");true');
      await delay(950);await snap('hello');
      for(const id of ['summit','orbit','home']){
        await evaluate('pick("location","'+id+'");true');
        if(lab==='bodyLab')await evaluate('pick("combined-kit","'+({summit:'Tobacco bomber',orbit:'Midnight tuxedo',home:'Breton knit'})[id]+'");true');
        await delay(750);await snap(id);
        if(id==='summit'){
          await evaluate('document.getElementById("detail").click();true');
          await waitFor('lab.world.speaking && document.getElementById("caption").textContent.includes("larches")',130);
          await evaluate('lab.world.command("stop");true');
        }
      }
      console.log(lab+' scenery and shader checks passed');
    }
    return;
  }
  if(process.argv.includes('--hands')){
    await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/female-lab.html?chat&world'});
    await waitFor('window.femaleLab?.world && femaleLab.performAction',250);
    const snap=async name=>{
      const image=await command('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(output,'hands-'+name+'.png'),Buffer.from(image.data,'base64'));
    };
    await delay(800);
    await snap('idle');
    for(const name of ['standing','seated']){
      if(name==='seated'){
        await evaluate('femaleLab.world.command("sit listening");true');
        await waitFor('femaleLab.world.seated',350);
      }
      await evaluate('document.getElementById("hold-action").checked=true;femaleLab.performAction("Wave");true');
      await waitFor('femaleLab.actionProgress()===.5');
      await snap(name);
      await evaluate('document.getElementById("hold-action").checked=false;true');
      await waitFor('femaleLab.actionProgress()===null');
      await snap(name+'-rest');
    }
    assert.deepEqual(errors,[]);
    return;
  }
  if(process.argv.includes('--sitting')){
    await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/female-lab.html?chat&world&seated'});
    const snap=async name=>{
      const image=await command('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(output,'seat-'+name+'.png'),Buffer.from(image.data,'base64'));
    };
    await waitFor('window.femaleLab?.world?.seated',250);
    await evaluate('window.w=femaleLab.world; true');
    await snap('listen');
    await evaluate('w.command("speak");true');
    await waitFor('!document.getElementById("speech").paused');
    assert.ok(await evaluate('document.getElementById("preview-gesture").click();!document.getElementById("speech").paused'));
    await evaluate('w.command("stop");true');
    await evaluate('w.command("sit cross left");true');
    await waitFor('w.seated&&!w.busy');
    await snap('cross');
    await evaluate('femaleLab.styles.legwear.set("Graphite pinstripe");w.command("describe the room");true');
    await waitFor('w.speaking && femaleLab.performance.state.jaw>.03 && w.speaking.left+w.speaking.right>.1');
    await snap('talk');
    await evaluate('w.command("lean back");femaleLab.camera.position.x+=2;femaleLab.camera.position.z-=2;true');
    await waitFor('w.seated&&!w.busy');
    await snap('side');
    await evaluate('w.command("stand, walk to the window");true');
    await waitFor('!w.busy && w.actor.position.x>-.05',300);
    await evaluate('w.command("sit feet left, nod");true');
    await waitFor('w.seated&&!w.busy',300);
    await snap('return');
    await evaluate('document.querySelector("#chat-seat").click();true');
    await waitFor('w.speaking && w.posture==="Reclined"',300);
    await waitFor('w.speaking && w.posture==="Cross right"',300);
    await waitFor('!w.busy&&w.seated&&w.posture==="Listening"',300);
    assert.deepEqual(errors,[]);
    console.log('Seated speech, posture changes, navigation and conversation passed.');
    return;
  }
  if(process.argv.includes('--world')){
    for(const [id,url] of [['femaleLab','female-lab.html?chat&world'],['bodyLab','body-lab.html?combined=1&world']]){
      await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/'+url});
      try{
        await waitFor('window.'+id+'?.world && document.getElementById("speech").readyState>=0');
        if(id==='bodyLab')assert.ok(await evaluate('bodyLab.outfit.garments.every(m=>m.visible)'));
        await evaluate('window.w='+id+'.world;w.command("walk left");true');
        await waitFor('w.actor.position.x<-.22');
        const snap=async suffix=>{
          const image=await command('Page.captureScreenshot',{format:'png'});
          fs.writeFileSync(path.join(output,id+'-'+suffix+'.png'),Buffer.from(image.data,'base64'));
        };
        await snap('walk');
        await waitFor('!w.moving && w.actor.position.x < -1.95');
        await evaluate('w.command("sunset");w.command("wave");true');
        await delay(900);await snap('sunset');
        await evaluate('w.command("night");w.command("center");w.command("speak");true');
        await waitFor('!document.getElementById("speech").paused && w.actor.position.x> -1.8');
        await evaluate('w.command("stop");true');
        assert.ok(await evaluate('!w.moving && document.getElementById("speech").paused'));
        await evaluate("w.command('please nod then say hello');true");
        await waitFor("w.speaking && document.getElementById('caption').textContent.includes('good to see you')");
        await waitFor(id==='femaleLab'?'femaleLab.performance.state.jaw>.03':'bodyLab.faceRig.weights.jaw>.03');
        await evaluate("w.command('stop');true");
        assert.ok(await evaluate("!w.busy && !w.speaking"));
        await evaluate("w.command('walk to the sofa, face me, then where are you?');true");
        await waitFor("w.speaking && document.getElementById('caption').textContent.includes('sofa')",250);
        await evaluate("w.command('stop');true");
        assert.deepEqual(errors,[]);
        console.log(id+' navigation, lights, gesture and audio passed.');
      }catch(error){
        console.log(await evaluate("[document.getElementById('status')?.textContent, document.getElementById('caption')?.textContent,document.querySelector('#apartment small')?.textContent,window.w?.busy,document.getElementById('rate')?.textContent]"),errors[0]?.exception?.description);
        throw error;
      }
    }
    return;
  }
  if(process.argv.includes('--auto-rig')){
    await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/auto-rig.html'});
    await delay(2400);
    console.log(await evaluate("document.getElementById('status')?.textContent"));
    if(errors.length)console.log(errors[0].exception?.description);
    await waitFor("!!window.autoRigPreview");
    console.log(await evaluate('autoRigPreview.fit'));
    const encoded=await evaluate("new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob([autoRigPreview.buffer]))})");
    fs.writeFileSync(path.join(output,'../auto-rig/hy3d-bound.glb'),Buffer.from(encoded.split(',')[1],'base64'));
    await evaluate("(()=>{const t=new DataTransfer(),input=document.getElementById('file');t.items.add(new File([autoRigPreview.buffer],'bound.glb'));input.files=t.files;input.dispatchEvent(new Event('change'));return true})()");
    await waitFor("!!window.autoRigPreview && document.getElementById('mode').disabled");
    await evaluate("document.getElementById('mood').value='Playful';document.getElementById('face').click();true");
    await delay(800);
    assert.ok(await evaluate('autoRigPreview.profile.state.CornerLiftR>.1'));
    const shot=await command('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(output,'../auto-rig/preview.png'),Buffer.from(shot.data,'base64'));
    await evaluate("document.getElementById('actions').firstChild.click();document.getElementById('audio').play().catch(()=>{});true");
    await waitFor('autoRigPreview.face.state.jaw>.08 && !document.getElementById("audio").paused');
    await evaluate("(async()=>{const t=new DataTransfer(),a=document.getElementById('audio'),file=document.getElementById('voice-file');t.items.add(new File([await (await fetch(a.src)).blob()],'sample.wav'));file.files=t.files;file.dispatchEvent(new Event('change'));return true})()");
    await waitFor("document.getElementById('audio').src.startsWith('blob:')");
    await evaluate("document.getElementById('restore-sample').click();true");
    await waitFor("!document.getElementById('audio').src.startsWith('blob:')");
    assert.deepEqual(errors,[]);
    const {strippedBody}=await import('./auto_rig_fixture.mjs');
    const bodyPath=path.join(profile,'body.glb');
    fs.writeFileSync(bodyPath,new Uint8Array(strippedBody()));
    const {root}=await command('DOM.getDocument');
    const {nodeId}=await command('DOM.querySelector',{nodeId:root.nodeId,selector:'#file'});
    await command('DOM.setFileInputFiles',{nodeId,files:[bodyPath]});
    await waitFor("window.autoRigPreview?.fit.full");
    await evaluate("document.getElementById('audio').play().catch(()=>{});true");
    await waitFor("autoRigPreview.weight>.5 && Math.abs(autoRigPreview.model.getObjectByName('upperarm01L').quaternion.z)>.05");
    const bodyShot=await command('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(output,'../auto-rig/body-test.png'),Buffer.from(bodyShot.data,'base64'));
    assert.deepEqual(errors,[]);
    console.log('Automatic binding, saved bust, custom audio and full-body speech motion passed.');
    return;
  }
  if(process.argv.includes('--library')) {
    await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/acting-review.html'});
    await waitFor('document.querySelectorAll("#faces img").length===10 && [...document.images].every(i=>i.naturalWidth>0)');
    await evaluate("document.querySelector('details').open=true;true");
    for(const [asset,ready] of [['identity-variant/female-lab','femaleLab?.speechTimingVerified'],['combined-lab/combined-lab','bodyLab?.faceRig']]) {
      await evaluate(`(async()=>{
        const f=document.querySelector('#file'),dt=new DataTransfer();
        let bytes=await (await fetch('../output/${asset}.glb')).arrayBuffer();
        document.getElementById('clear-map').click();
        if('${asset}'.startsWith('identity-variant')){
          const {remapRig}=await import('./rig-profile.js');
          const map=await (await fetch('./example-bindings.json')).json();
          const inverse=Object.fromEntries(Object.entries(map).map(([key,aliases])=>[key,Object.fromEntries(Object.entries(aliases).map(([a,b])=>[b,a]))]));
          bytes=remapRig(bytes,inverse);
          const mapping=new DataTransfer();
          mapping.items.add(new File([JSON.stringify(map)],'map.json'));
          document.getElementById('bindings').files=mapping.files;
        }
        dt.items.add(new File([bytes],'test.glb'));
        f.files=dt.files;await f.onchange();return true;
      })()`);
      await delay(1700);
      console.log(await evaluate("[document.getElementById('report').textContent,document.querySelector('iframe').contentDocument.getElementById('status')?.textContent,document.querySelector('iframe').contentDocument.getElementById('speech-status')?.textContent]"));
      if(errors.length)console.log(errors[0].exception?.description);
      await waitFor(`Boolean(document.getElementById('player').contentWindow.${ready})`);
      if(asset.startsWith('identity-variant')){
        assert.ok(await evaluate(`(()=>{
          const lab=document.getElementById('player').contentWindow.femaleLab;
          lab.setExpression('Playful');
          lab.performAction('Wave');
          return lab.facialProfile.records.length===1 && lab.styles.hair.names.length===3 && lab.styles.outfit.names.length===3;
        })()`));
      }
      console.log(await evaluate("document.getElementById('report').textContent"));
    }
    assert.deepEqual(errors,[]);
    console.log('Library and local rig imports passed.');
    return;
  }
  if(process.argv.includes('--combined-styles')) {
    await command('Page.navigate',{url:'http://127.0.0.1:8873/preview/body-lab.html?combined=1'});
    await waitFor('window.bodyLab?.faceRig && !document.getElementById("combined-styles").hidden');
    await evaluate(`for (const [id,value] of [['combined-face','Angry'],['combined-kit','Berry'],['combined-hair','Quiff']]) {
      const e=document.getElementById(id);if(e.disabled)throw new Error(id+' disabled');e.value=value;e.dispatchEvent(new Event('change'))
    }document.querySelector('#combined-actions button').click();true`);
    await waitFor('bodyLab.expressionPose.BrowLower>.5');
    const shot=await command('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(output,'combined-acting.png'),Buffer.from(shot.data,'base64'));
    assert.deepEqual(errors,[]);
    console.log('Combined styles passed.');
    return;
  }
  if(process.argv.includes('--chat')) query.set('chat','');
  if(process.argv.includes('--variant')) query.set('identity','variant');
  await command('Page.navigate', {url:'http://127.0.0.1:8873/preview/female-lab.html?'+query});
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await evaluate('Boolean(window.femaleLab)')) break;
    await delay(100);
  }
  assert.equal(await evaluate('femaleLab.bones.length'), 163);
  if(process.argv.includes('--acting')) {
    const prefix=process.argv.includes('--variant')?'variant':'aster';
    await command('Emulation.setDeviceMetricsOverride',{width:900,height:560,deviceScaleFactor:1,mobile:false});
    await waitFor('femaleLab.speechTimingVerified');
    await evaluate("document.getElementById('face-view').click();true");
    await waitFor('Math.abs(femaleLab.controls.target.y-1.53)<.06');
    for(const name of process.argv.includes('--poses-only')?[]:['Angry','Playful','Sad','Skeptical','Joyful','Surprised','Curious','Concerned','Friendly','Neutral']) {
      await evaluate(`femaleLab.setExpression('${name}');document.getElementById('auto-blink').checked=false;femaleLab.performance.setAutoBlink(false);true`);
      await delay(550);
      await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      assert.equal(await evaluate('femaleLab.facialProfile.records.length'),1);
      if(name==='Angry')assert.ok(await evaluate('femaleLab.facialProfile.state.NoseWrinkle>.1'));
      if(name==='Playful')assert.ok(await evaluate('femaleLab.facialProfile.state.CornerLiftR>.1'));
      const shot=await command('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:560,height:560,scale:.65}});
      fs.writeFileSync(path.join(output,`${prefix}-${name}.png`),Buffer.from(shot.data,'base64'));
    }
    if(process.argv.includes('--faces-only')) {
      assert.deepEqual(errors,[]);
      console.log('Rendered all expressions on '+prefix);
      return;
    }
    await evaluate("document.getElementById('portrait-view').click(); document.getElementById('hold-action').checked=true;true");
    for(const [index,gesture] of [[1,'Wave'],[2,'Welcome']]) {
      await evaluate(`for (const item of Object.values(femaleLab.styles)) {item.set(item.names[${index}]);} true`);
      await delay(900);
      await evaluate(`femaleLab.performAction('${gesture}');true`);
      await waitFor('femaleLab.actionProgress()>=.499');
      await evaluate('new Promise(r=>requestAnimationFrame(()=>r(true)))');
      const shot=await command('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:560,height:560,scale:1}});
      fs.writeFileSync(path.join(output,`${prefix}-${gesture}.png`),Buffer.from(shot.data,'base64'));
    }
    assert.deepEqual(errors,[]);
    console.log('Acting review rendered for '+prefix);
    return;
  }
  if (process.argv.includes('--voice-test')) {
    await waitFor('femaleLab.speechTimingVerified && femaleLab.voice.beats.length>0');
    if(process.argv.includes('--gesture-test')){
      assert.equal(await evaluate("document.getElementById('reply-gesture').options.length"),36);
      await evaluate("document.getElementById('reply-library').open=true;document.getElementById('reply-gesture').value='weigh-options';document.getElementById('reply-gesture').onchange();document.getElementById('preview-gesture').click();true");
      await waitFor("document.getElementById('gesture-status').textContent==='Playing weigh options'");
      await delay(1200);
      const preview=await command('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(output,'gesture-preview.png'),Buffer.from(preview.data,'base64'));
      await waitFor("document.getElementById('gesture-status').textContent==='At rest'");
      await evaluate("document.getElementById('reply-library').open=false;document.getElementById('face-view').click();true");
      await delay(950);
      const face=await command('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(output,process.argv.includes('--variant')?'face-variant.png':'face-chat.png'),Buffer.from(face.data,'base64'));
    }
    await evaluate(`document.getElementById('portrait-view').click();
      document.getElementById('mood').value='Curious';
      document.getElementById('mood').onchange();
      document.getElementById('speech').play().then(()=>true)`);
    await waitFor('femaleLab.performanceLayer.active && femaleLab.performance.state.jaw>.08');
    await waitFor('document.getElementById("speech").currentTime>1.5');
    if(process.argv.includes('--chat')){
      assert.ok(await evaluate('femaleLab.bodyDrive.bones.length>=9'));
      await waitFor("femaleLab.facialProfile.records.some(({mesh:m})=>['LipVolume','ChinFollow','Compression'].some(k=>Math.abs(m.morphTargetInfluences[m.morphTargetDictionary['Act_'+k]])>.01))");
      await evaluate("(()=>{const a=document.getElementById('speech'),g=femaleLab.voice.gestures[0];a.playbackRate=.4;a.currentTime=(g.start+g.end)/2-.25;return true})()");
      await waitFor("document.getElementById('gesture-status').textContent.startsWith('Playing') && Math.max(...['wristL','wristR'].map(n=>femaleLab.model.getObjectByName(n).matrixWorld.elements[13]))>1.055");
      const frame=await command('Page.captureScreenshot',{format:'png'});
      const beatFile=process.argv.includes('--variant')?'conversation-beat-variant.png':'conversation-beat.png';
      fs.writeFileSync(path.join(output,beatFile),Buffer.from(frame.data,'base64'));
      await evaluate("document.getElementById('speech').playbackRate=1;true");
    }
    await waitFor('femaleLab.bones.filter(b=>/upperarm01/.test(b.name)).every(b=>b.quaternion.angleTo(femaleLab.rest.get(b))>.25)');
    console.log(await evaluate(`[document.getElementById('rate').textContent, femaleLab.voice.beats.length,
      femaleLab.bones.filter(b=>/upperarm01/.test(b.name)).map(b=>[b.name,b.quaternion.angleTo(femaleLab.rest.get(b))])]`));
    const shot = await command('Page.captureScreenshot', {format:'png'});
    fs.writeFileSync(path.join(output,'voice-review.png'),Buffer.from(shot.data,'base64'));
    await evaluate(`document.getElementById('speech').currentTime=5;true`);
    await waitFor('document.getElementById("speech").currentTime>5.1 && femaleLab.performanceLayer.active');
    await evaluate(`document.getElementById('speech').pause();true`);
    await waitFor('!femaleLab.performanceLayer.active');
    assert.ok(await evaluate(`fetch('../output/speech-sample.wav').then(r=>r.blob()).then(blob=>femaleLab.loadVoice(blob))`));
    assert.equal(await evaluate('femaleLab.voice.timed'), false);
    await evaluate(`document.getElementById('speech').play().then(()=>true)`);
    await waitFor('femaleLab.performanceLayer.active && femaleLab.performance.state.jaw>.06');
    await evaluate(`document.getElementById('restore-sample').click();true`);
    await waitFor('femaleLab.speechTimingVerified && !femaleLab.performanceLayer.active && document.getElementById("speech").paused');
    if(process.argv.includes('--gesture-test')){
      await evaluate("document.getElementById('speak-now').click();true");
      await waitFor("femaleLab.performanceLayer.active");
      await evaluate("document.getElementById('speech').currentTime=femaleLab.voice.duration-.12;true");
      await waitFor("document.getElementById('speech').ended");
      await evaluate("document.getElementById('speak-now').click();true");
      await waitFor("document.getElementById('gesture-status').textContent.startsWith('Playing')");
      await evaluate("document.getElementById('speech').pause();true");
      assert.ok(await evaluate("fetch('../output/speech-sample.wav').then(r=>r.blob()).then(b=>femaleLab.loadVoice(b,{gestures:[{id:'ask',start:.2,text:'Which?'}]}))"));
      assert.equal(await evaluate("femaleLab.voice.gestures[0].text"),'Which?');
    }
    assert.deepEqual(errors,[]);
    console.log('Voice tests passed including seek, custom voice, pause and restore.');
    return;
  }
  if (process.argv.includes('--mouth-only')) {
    await evaluate("document.getElementById('mouth-view').click(); true");
    await waitFor('Math.abs(femaleLab.controls.target.y-1.495)<.00001');
    for (const pose of ['closed', 'open', 'round', 'tongue', 'labiodental']) {
      await evaluate(`femaleLab.reset(); document.getElementById('mouth-check').value='${pose}'; document.getElementById('mouth-check').onchange({target:document.getElementById('mouth-check')}); femaleLab.performance.update(.1, 1); true`);
      await waitFor(pose === 'closed' ? 'femaleLab.performance.state.shapes.LipSeal>.99' : pose === 'labiodental' ? 'femaleLab.performance.state.shapes.LowerLipRoll>.69' : 'femaleLab.performance.state.jaw>.29');
      for (let frame = 0; frame < 8; frame++) await evaluate('femaleLab.performance.update(.1, 1); true');
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(output, `mouth-review-${pose}.png`), Buffer.from(shot.data, 'base64'));
    }
    for (const time of [1, 5, 9]) {
      await evaluate(`(async () => {
        const module = await import('./female-articulation-speech.js');
        const data = await (await fetch('../output/speech-sample.json')).json();
        femaleLab.reset();
        femaleLab.performance.setSpeechPose(module.sampleArticulationSpeech(module.prepareCues(data.cues), ${time}));
        femaleLab.performance.update(.1, ${time});
        return true;
      })()`);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(output, `mouth-review-speech-${time}.png`), Buffer.from(shot.data, 'base64'));
    }
    assert.deepEqual(errors, []);
    console.log('Focused mouth rendering passed: closed, open, rounded, tongue, F/V and three timed speech poses.');
    return;
  }
  assert.ok(await evaluate('femaleLab.grounding.state.sampledVertices > 0'));
  assert.equal(await evaluate('femaleLab.room.grid.visible'), false);
  await evaluate("document.getElementById('grid').checked=true; document.getElementById('grid').onchange({target:document.getElementById('grid')}); document.getElementById('portrait-view').click(); true");
  assert.equal(await evaluate('femaleLab.room.grid.visible'), true);
  await waitFor('Math.abs(femaleLab.controls.target.y-1.3)<.001');
  assert.ok(await evaluate('Math.abs(femaleLab.controls.target.y-1.3)<.001'), 'Camera did not finish easing');
  await evaluate("document.getElementById('presentation').click(); true");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('aside')).display"), 'none');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})); document.getElementById('grid').checked=false; document.getElementById('grid').onchange({target:document.getElementById('grid')}); document.getElementById('body-view').click(); true");
  assert.equal(await evaluate("document.body.classList.contains('presentation')"), false);
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await evaluate('Boolean(femaleLab.speechTimingVerified)')) break;
    await delay(100);
  }
  assert.ok(await evaluate('femaleLab.speechTimingVerified'), 'Sample timing not verified');
  for (let index = 0; index < 7; index++) {
    await evaluate(`document.getElementById('clip').value='${index}'; document.getElementById('clip').onchange(); document.getElementById('time').value='1.5'; document.getElementById('time').oninput({target:document.getElementById('time')}); true`);
    assert.ok(await evaluate('femaleLab.bones.every(bone=>bone.quaternion.toArray().every(Number.isFinite))'));
    if (index > 0) assert.ok(await evaluate('femaleLab.bones.some(bone=>bone.quaternion.angleTo(femaleLab.rest.get(bone))>.01)'), 'Diagnostic clip did not animate');
    if ([1, 2, 4].includes(index)) {
      await evaluate(`document.getElementById('${index === 4 ? 'face' : 'body'}-view').click(); true`);
      await delay(300);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(output, `browser-clip-${index}.png`), Buffer.from(shot.data, 'base64'));
    }
  }
  await evaluate("femaleLab.reset(); document.getElementById('bone').value=String(femaleLab.bones.findIndex(bone=>bone.name==='jaw')); document.getElementById('x').value='10'; document.getElementById('x').oninput(); true");
  assert.ok(await evaluate("femaleLab.bones.find(bone=>bone.name==='jaw').quaternion.angleTo(femaleLab.rest.get(femaleLab.bones.find(bone=>bone.name==='jaw')))>.1"));
  await evaluate('femaleLab.reset(); true');
  await evaluate("document.getElementById('capture').onclick().then(()=>true)");
  assert.equal(await evaluate('femaleLab.clips.length'), 8);
  await evaluate("document.getElementById('play').click(); document.getElementById('time').value='5'; document.getElementById('time').oninput({target:document.getElementById('time')}); document.getElementById('body-view').click(); true");
  assert.ok(await evaluate('femaleLab.bones.every(bone=>bone.quaternion.toArray().every(Number.isFinite))'));
  assert.ok(await evaluate("femaleLab.bones.some(bone=>bone.name.startsWith('upperarm') && bone.quaternion.angleTo(femaleLab.rest.get(bone))>.1)"));
  await delay(400);
  const captureShot = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'browser-captured-motion.png'), Buffer.from(captureShot.data, 'base64'));
  await evaluate("document.getElementById('capture-mode').value='whole'; document.getElementById('capture-mode').onchange(); document.getElementById('capture').onclick().then(()=>true)");
  const supportReview = await evaluate(`(() => {
    femaleLab.playback.pause();
    femaleLab.support.reset();
    let previous = null, previousCorrected = null;
    const report = {rawFootTravel:0, correctedFootTravel:0, supportFrames:0, maximumCorrection:0};
    const frames = Math.floor(femaleLab.playback.state.duration * 30);
    for (let frame = 0; frame <= frames; frame++) {
      femaleLab.playback.seek(frame / 30);
      const feet = femaleLab.support.sample();
      const rotations = femaleLab.bones.map(bone => bone.quaternion.toArray());
      const state = femaleLab.support.update(1/30);
      if (femaleLab.bones.some((bone,index) => bone.quaternion.toArray().some((value,axis) => value !== rotations[index][axis]))) throw new Error('Support correction changed joints');
      const corrected = feet.map(foot => ({x:foot.x+state.x,z:foot.z+state.z}));
      if (previous) for (let side=0;side<2;side++) {
        report.rawFootTravel += Math.hypot(feet[side].x-previous[side].x,feet[side].z-previous[side].z);
        report.correctedFootTravel += Math.hypot(corrected[side].x-previousCorrected[side].x,corrected[side].z-previousCorrected[side].z);
      }
      if (state.contacts) report.supportFrames++;
      report.maximumCorrection = Math.max(report.maximumCorrection, Math.hypot(state.x,state.z));
      previous=feet; previousCorrected=corrected;
    }
    femaleLab.support.reset();
    return report;
  })()`);
  assert.ok(supportReview.maximumCorrection <= .080001);
  assert.ok(Object.values(supportReview).every(Number.isFinite));
  console.log('Whole-body support review (travel includes intentional movement):', supportReview);
  fs.writeFileSync(path.join(output, 'support-review.json'), JSON.stringify(supportReview, null, 2));
  await evaluate("document.getElementById('time').value='0'; document.getElementById('time').oninput({target:document.getElementById('time')}); document.getElementById('support').checked=true; document.getElementById('support').onchange(); femaleLab.playback.resume(); true");
  await waitFor('Math.hypot(femaleLab.support.state.x,femaleLab.support.state.z)>.001');
  await evaluate('femaleLab.playback.pause(); true');
  const pausedSupport = await evaluate('femaleLab.support.state');
  const supportShot = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'browser-support.png'), Buffer.from(supportShot.data, 'base64'));
  await delay(300);
  assert.deepEqual(await evaluate('femaleLab.support.state'), pausedSupport, 'Paused support drifted');
  await evaluate("document.getElementById('time').value='0'; document.getElementById('time').oninput({target:document.getElementById('time')}); true");
  assert.equal(await evaluate('Math.hypot(femaleLab.support.state.x,femaleLab.support.state.z)'), 0, 'Scrub retained stale support');
  await evaluate("document.getElementById('support').checked=false; document.getElementById('support').onchange(); true");
  const clearanceReview = await evaluate(`(() => {
    femaleLab.playback.pause();
    let minimum = Infinity, maximumLift = 0;
    for (let frame = 0; frame <= 32; frame++) {
      femaleLab.playback.seek(femaleLab.playback.state.duration * frame / 32);
      const before = femaleLab.bones.map(bone => bone.quaternion.toArray());
      const state = femaleLab.grounding.update(1/30);
      if (femaleLab.bones.some((bone,index) => bone.quaternion.toArray().some((value,axis) => value !== before[index][axis]))) throw new Error('Grounding altered joint rotations');
      minimum = Math.min(minimum, state.minimumHeight);
      maximumLift = Math.max(maximumLift, state.lift);
    }
    return {minimum, maximumLift};
  })()`);
  assert.ok(clearanceReview.minimum >= -.004001, 'Sampled foot geometry penetrated floor clearance');
  assert.ok(Number.isFinite(clearanceReview.maximumLift));
  console.log('Whole-body sampled clearance:', clearanceReview);
  assert.ok(await evaluate(`(() => {
    const original = femaleLab.model.position.y;
    femaleLab.model.position.y -= .1;
    const correction = femaleLab.grounding.update(1/30);
    femaleLab.model.position.y = original;
    femaleLab.grounding.reset();
    return correction.lift > .05 && correction.minimumHeight >= -.004001;
  })()`), 'Real skinned foot penetration was not corrected');
  await evaluate("document.getElementById('time').value='5'; document.getElementById('time').oninput({target:document.getElementById('time')}); true");
  assert.ok(await evaluate("femaleLab.bones.some(bone=>bone.name.startsWith('upperleg') && bone.quaternion.angleTo(femaleLab.rest.get(bone))>.01)"), 'Whole-body mode did not move legs');
  const heldLegs = await evaluate("femaleLab.bones.filter(bone=>bone.name.startsWith('upperleg')).map(bone=>bone.quaternion.toArray())");
  await evaluate("document.getElementById('expression').value='Friendly'; document.getElementById('expression').onchange({target:document.getElementById('expression')}); true");
  await delay(400);
  assert.deepEqual(await evaluate("femaleLab.bones.filter(bone=>bone.name.startsWith('upperleg')).map(bone=>bone.quaternion.toArray())"), heldLegs, 'Expression reset a paused capture pose');
  const wholeShot = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'browser-captured-whole.png'), Buffer.from(wholeShot.data, 'base64'));
  await evaluate('femaleLab.playback.resume(); femaleLab.playback.update(30); true');
  assert.ok(await evaluate('femaleLab.playback.state.finished && !femaleLab.playback.state.playing'));
  const finalCapturePose = await evaluate("femaleLab.bones.filter(bone=>bone.name.startsWith('upperarm')).map(bone=>bone.quaternion.toArray())");
  await delay(300);
  assert.deepEqual(await evaluate("femaleLab.bones.filter(bone=>bone.name.startsWith('upperarm')).map(bone=>bone.quaternion.toArray())"), finalCapturePose, 'Capture looped instead of holding the end pose');
  await waitFor("document.getElementById('play').textContent === 'Replay'");
  await evaluate("document.getElementById('play').click(); true");
  assert.ok(await evaluate('femaleLab.playback.state.playing && !femaleLab.playback.state.finished'));
  await evaluate("document.getElementById('capture-source').value='motion1'; document.getElementById('capture-source').onchange(); const pendingCapture=document.getElementById('capture').onclick(); femaleLab.reset(); pendingCapture.then(()=>true)");
  assert.ok(await evaluate('femaleLab.bones.every(bone=>bone.quaternion.angleTo(femaleLab.rest.get(bone))<1e-6)'), 'Cancelled capture started after reset');
  assert.equal(await evaluate('femaleLab.clips.length'), 9, 'Cancelled capture should not install a clip');
  await evaluate("document.getElementById('capture-mode').value='upper'; document.getElementById('capture-mode').onchange(); document.getElementById('capture').onclick().then(()=>true)");
  assert.ok(await evaluate("femaleLab.playback.state.clip.name.includes('motion1')"));
  await delay(400);
  assert.ok(await evaluate('femaleLab.bones.every(bone=>bone.quaternion.toArray().every(Number.isFinite))'));
  await evaluate("document.getElementById('capture-mode').value='whole'; document.getElementById('capture-mode').onchange(); const scrubPending=document.getElementById('capture').onclick(); document.getElementById('time').value='1.25'; document.getElementById('time').oninput({target:document.getElementById('time')}); scrubPending.then(()=>true)");
  assert.ok(await evaluate("femaleLab.playback.state.clip.name.includes('upper body') && Math.abs(femaleLab.playback.state.time-1.25)<.001 && !femaleLab.playback.state.playing"), 'Late capture replaced a scrubbed pose');
  assert.equal(await evaluate('femaleLab.clips.length'), 10, 'Scrub-cancelled clip was installed');
  await evaluate("document.getElementById('capture-mode').value='upper'; document.getElementById('capture-mode').onchange(); const invalidClip=femaleLab.clips.find(clip=>clip.name.includes('motion1')); const originalName=invalidClip.tracks[0].name; invalidClip.tracks[0].name='missing_review_test_joint.quaternion'; document.getElementById('capture').onclick().then(()=>{invalidClip.tracks[0].name=originalName; return true;})");
  assert.ok(await evaluate("document.getElementById('capture-status').textContent.startsWith('Capture unavailable:')"), 'Capture validation failure was hidden');
  await evaluate("document.getElementById('capture-source').value='motion3'; document.getElementById('capture-mode').value='upper'; document.getElementById('capture-mode').onchange(); true");
  await evaluate('femaleLab.reset(); true');
  assert.ok(await evaluate('femaleLab.bones.every(bone=>bone.quaternion.angleTo(femaleLab.rest.get(bone))<1e-6)'));
  await evaluate("document.getElementById('face-view').click(); document.getElementById('expression').value='Friendly'; document.getElementById('expression').onchange({target:document.getElementById('expression')}); true");
  await waitFor('femaleLab.performance.state.shapes.Smile>.5');
  assert.ok(await evaluate('femaleLab.performance.state.shapes.CheekRaiseL>.37 && femaleLab.performance.state.shapes.LidTightenL>.13'));
  let shot = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'browser-friendly.png'), Buffer.from(shot.data, 'base64'));
  await evaluate("document.getElementById('blink').value='1'; document.getElementById('blink').oninput({target:document.getElementById('blink')}); true");
  await waitFor('femaleLab.performance.state.shapes.BlinkL>.95 && femaleLab.performance.state.shapes.BlinkR>.95');
  assert.ok(await evaluate('femaleLab.performance.state.shapes.LidTightenL<.01 && femaleLab.performance.state.shapes.LidTightenR<.01'));
  shot = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'browser-blink.png'), Buffer.from(shot.data, 'base64'));
  await evaluate("femaleLab.reset(); document.getElementById('speech').play().then(()=>true)");
  let spoke = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    await delay(100);
    if (await evaluate('femaleLab.performance.state.jaw>.02')) { spoke = true; break; }
  }
  assert.ok(spoke, 'Sample audio did not drive the jaw');
  await evaluate("document.getElementById('speech').pause(); true");
  await waitFor('femaleLab.performance.state.jaw<.001');
  await evaluate("document.getElementById('speech').play().then(()=>true)");
  await evaluate("document.getElementById('clip').value='1'; document.getElementById('clip').onchange(); true");
  await delay(300);
  assert.ok(await evaluate("document.getElementById('speech').paused && !femaleLab.performance.state.enabled"), 'Speech driver overrides diagnostic reset');
  await evaluate('femaleLab.reset(); true');
  await evaluate("document.getElementById('jaw-open').value='1'; document.getElementById('jaw-open').oninput({target:document.getElementById('jaw-open')}); document.getElementById('pucker').value='1'; document.getElementById('pucker').oninput({target:document.getElementById('pucker')}); true");
  await waitFor('femaleLab.performance.state.jaw>.95 && femaleLab.performance.state.shapes.LipPucker>.95');
  shot = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(output, 'browser-pucker-open.png'), Buffer.from(shot.data, 'base64'));
  await evaluate('femaleLab.reset(); true');
  await evaluate("document.getElementById('capture').onclick().then(()=>document.getElementById('speech').play()).then(()=>true)");
  const layeredTime = await evaluate("Number(document.getElementById('time').value)");
  await delay(500);
  assert.ok(await evaluate(`Number(document.getElementById('time').value)>${layeredTime} && !document.getElementById('speech').paused`), 'Face driver stopped captured body playback');
  await evaluate('femaleLab.reset(); true');
  for (const name of ['body', 'face', 'portrait']) {
    await evaluate(`document.getElementById('${name}-view').click(); true`);
    const expectedHeight = { body: .85, face: 1.53, portrait: 1.3 }[name];
    await waitFor(`Math.abs(femaleLab.controls.target.y-${expectedHeight})<.00001`);
    const shot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(output, `browser-${name}.png`), Buffer.from(shot.data, 'base64'));
  }
  await evaluate("femaleLab.reset(); document.getElementById('face-view').click(); true");
  await waitFor('Math.abs(femaleLab.controls.target.y-1.53)<.00001');
  const mouthChecks = { closed: 'LipSeal', open: 'jaw', round: 'LipPucker', tongue: 'TongueLift' };
  for (const [name, shape] of Object.entries(mouthChecks)) {
    await evaluate(`femaleLab.reset(); document.getElementById('mouth-check').value='${name}'; document.getElementById('mouth-check').onchange({target:document.getElementById('mouth-check')}); true`);
    await waitFor(shape === 'jaw' ? 'femaleLab.performance.state.jaw>.79' : `femaleLab.performance.state.shapes.${shape}>${name === 'closed' ? .99 : .84}`);
    if (name === 'closed') assert.ok(await evaluate('femaleLab.performance.state.jaw<.001'));
    const mouthShot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(output, `browser-mouth-${name}.png`), Buffer.from(mouthShot.data, 'base64'));
  }
  await evaluate('femaleLab.reset(); true');
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: diagnostics, captured motion, expressions, blink, verified speech timing, interruption and reset; no runtime exceptions.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  if (socket) socket.close();
  if (browser) browser.kill();
  server.kill();
});
