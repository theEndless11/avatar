const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aster-face-check-'));
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs')], { windowsHide: true, stdio: 'ignore' });
let browser, socket;
async function main() {
  browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  browser.on('error', error => console.error(error.message));
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let attempt = 0; !fs.existsSync(portFile) && attempt < 100; attempt++) await delay(100);
  assert.ok(fs.existsSync(portFile), 'Chrome did not start its debugging endpoint');
  const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map(), errors = [];
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (pending.has(message.id)) {
      const { resolve, reject, timer } = pending.get(message.id); clearTimeout(timer); pending.delete(message.id);
      if (message.error) reject(new Error(JSON.stringify(message.error))); else resolve(message.result);
    }
  };
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 45000);
      pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression, userGesture = false) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  await command('Runtime.enable');
  await command('Page.enable');
  await command('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  if (process.argv.includes('--combined')) {
    await command('Page.navigate', { url: 'http://127.0.0.1:8873/preview/body-lab.html?combined=1' });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate('Boolean(window.bodyLab?.faceRig)')) break;
      await delay(100);
    }
    assert.ok(await evaluate('Boolean(window.bodyLab?.faceRig)'), await evaluate("document.getElementById('status').textContent"));
    assert.equal(await evaluate('bodyLab.gestureTiming'), 'measured-loudness');
    await evaluate("if(document.getElementById('pause').textContent==='Pause')document.getElementById('pause').click(); document.getElementById('outfit').click(); true");
    for (const name of ['Idle','Listening','Explain','Wave','HandOpenClose']) {
      await evaluate(`document.getElementById('motion').value='${name}'; document.getElementById('motion').onchange(); bodyLab.motion.update(1); true`);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname,'output','combined-lab',`browser-${name}.png`),Buffer.from(shot.data,'base64'));
    }
    const playback = await command('Runtime.evaluate', { expression: "document.getElementById('speech').play()", awaitPromise:true, userGesture:true });
    assert.ok(!playback.exceptionDetails);
    await evaluate("document.getElementById('speech').pause(); document.getElementById('speech').currentTime=1.47; document.getElementById('face-close').click(); true");
    await delay(200);
    const face = await evaluate('bodyLab.faceRig.weights');
    assert.ok(face.jaw > 0);
    const gestureBones = "['Neck','Chest','Forearm_l','Forearm_r'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())";
    const bodyPose = await evaluate(gestureBones);
    await delay(100);
    assert.deepEqual(await evaluate('bodyLab.faceRig.weights'), face);
    assert.deepEqual(await evaluate(gestureBones), bodyPose);
    await evaluate("document.getElementById('gesture-strength').value='0'; document.getElementById('gesture-strength').onchange({target:document.getElementById('gesture-strength')}); true");
    assert.notDeepEqual(await evaluate(gestureBones), bodyPose);
    await evaluate("document.getElementById('gesture-strength').value='1'; document.getElementById('gesture-strength').onchange({target:document.getElementById('gesture-strength')}); document.getElementById('speech').currentTime=4; true");
    await delay(100);
    await evaluate("document.getElementById('speech').currentTime=1.47; true");
    await delay(100);
    assert.deepEqual(await evaluate(gestureBones), bodyPose);
    const shot = await command('Page.captureScreenshot', {format:'png'});
    fs.writeFileSync(path.join(__dirname,'output','combined-lab','browser-speaking.png'),Buffer.from(shot.data,'base64'));
    for (const [name, horizontal] of [['left', -.65], ['right', .65]]) {
      await evaluate(`bodyLab.camera.position.set(${horizontal}, bodyLab.orbit.target.y, .3); bodyLab.orbit.update(); true`);
      await delay(200);
      const profile = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', `browser-speaking-${name}.png`), Buffer.from(profile.data, 'base64'));
      assert.deepEqual(await evaluate('bodyLab.faceRig.weights'), face);
    }
    await evaluate("document.getElementById('full').click(); true");
    await delay(200);
    const fullSpeech = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', 'browser-speaking-body.png'), Buffer.from(fullSpeech.data, 'base64'));
    const events = await evaluate('bodyLab.motion.speechGestures.filter(event=>event.side)');
    for (const kind of ['beat', 'present', 'offer']) {
      const event = events.find(event => event.kind === kind);
      assert.ok(event, `Missing ${kind} speech gesture`);
      await evaluate(`document.getElementById('speech').currentTime=${event.peak}; true`);
      await delay(150);
      const capture = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', `browser-gesture-${kind}.png`), Buffer.from(capture.data, 'base64'));
      const fingers = "['Finger3_1_l','Finger3_1_r'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())";
      const frozen = await evaluate(fingers);
      await delay(100);
      assert.deepEqual(await evaluate(fingers), frozen);
      await evaluate(`document.getElementById('${event.side === 'l' ? 'left-close' : 'right-close'}').click(); true`);
      await delay(200);
      const handCapture = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', `browser-gesture-${kind}-hand.png`), Buffer.from(handCapture.data, 'base64'));
      await evaluate("document.getElementById('full').click(); true");
      await delay(200);
    }
    await evaluate("document.getElementById('face-close').click(); document.getElementById('speech').currentTime=2.5; document.getElementById('face-presence').checked=true; document.getElementById('face-presence').onchange(); true");
    await delay(150);
    assert.equal(await evaluate('bodyLab.presencePose.blink'), 1, JSON.stringify(await evaluate("({time:document.getElementById('speech').currentTime,presence:bodyLab.presencePose,status:document.getElementById('speech-status').textContent})")));
    const presence = await evaluate('bodyLab.presencePose');
    await delay(100);
    assert.deepEqual(await evaluate('bodyLab.presencePose'), presence);
    await evaluate("document.getElementById('speech').currentTime=1.47; true");
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate("!document.getElementById('speech').seeking")) break;
      await delay(50);
    }
    assert.equal(await evaluate("document.getElementById('speech').seeking"), false);
    await evaluate("document.getElementById('speech').dispatchEvent(new Event('seeked')); true");
    const speechJaw = await evaluate('bodyLab.faceRig.weights.jaw');
    for (const expression of ['warm', 'bright', 'curious', 'thoughtful', 'focused', 'neutral']) {
      await evaluate(`document.getElementById('expression').value='${expression}'; document.getElementById('expression').onchange({target:document.getElementById('expression')}); true`);
      await delay(150);
      assert.equal(await evaluate('bodyLab.faceRig.weights.jaw'), speechJaw);
      assert.equal(await evaluate('bodyLab.faceRig.weights.smile'), ({warm:.25,bright:.5,curious:.05}[expression] ?? 0) * .65);
      const expectedBrow = { curious: 'BrowRaise', thoughtful: 'BrowInnerUp', focused: 'BrowLower' }[expression];
      if (expectedBrow) assert.ok(await evaluate(`(()=>{let count=0;bodyLab.model.traverse(mesh=>{if(mesh.morphTargetDictionary?.${expectedBrow}!==undefined && mesh.morphTargetInfluences[mesh.morphTargetDictionary.${expectedBrow}]>0)count++});return count>=2})()`));
      const expressionImage = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', `browser-expression-${expression}.png`), Buffer.from(expressionImage.data, 'base64'));
    }
    const expressionPlayback = await command('Runtime.evaluate', { expression: "document.getElementById('speech').play()", awaitPromise: true, userGesture: true });
    assert.ok(!expressionPlayback.exceptionDetails);
    const initialExpression = await evaluate("document.getElementById('expression').value='curious'; document.getElementById('expression').onchange({target:document.getElementById('expression')}); ({pose:bodyLab.expressionPose,time:document.getElementById('speech').currentTime})");
    assert.equal(initialExpression.pose.BrowRaise, 0);
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(`document.getElementById('speech').currentTime >= ${initialExpression.time + .7}`)) break;
      await delay(100);
    }
    assert.ok(await evaluate(`document.getElementById('speech').currentTime >= ${initialExpression.time + .7}`), 'Audio must advance through the expression transition');
    await evaluate("document.getElementById('speech').pause(); document.getElementById('speech').dispatchEvent(new Event('seeked')); true");
    assert.equal(await evaluate('bodyLab.expressionPose.BrowRaise'), .65);
    const frozenExpression = await evaluate('bodyLab.expressionPose');
    await delay(100);
    assert.deepEqual(await evaluate('bodyLab.expressionPose'), frozenExpression);
    await evaluate("document.getElementById('expression').value='neutral'; document.getElementById('expression').onchange({target:document.getElementById('expression')}); document.getElementById('stop-speech').click(); true");
    assert.equal(await evaluate('bodyLab.faceRig.weights.jaw'), 0);
    assert.equal(await evaluate('bodyLab.faceRig.weights.seal'), 1);
    for (const state of ['idle', 'listening', 'thinking']) {
      await evaluate(`document.getElementById('conversation-${state}').click(); true`);
      assert.equal(await evaluate('bodyLab.conversation.state'), state);
      assert.equal(await evaluate('bodyLab.conversation.enabled'), true);
      assert.equal(await evaluate('bodyLab.motion.selected'), state === 'listening' ? 'Listening' : 'Idle');
      assert.equal(await evaluate("document.getElementById('expression').value"), { idle: 'neutral', listening: 'curious', thinking: 'thoughtful' }[state]);
      assert.equal(await evaluate('bodyLab.faceRig.weights.jaw'), 0);
    }
    await evaluate("document.getElementById('speech').play().then(()=>true)", true);
    await delay(200);
    assert.equal(await evaluate('bodyLab.conversation.state'), 'speaking');
    await evaluate("document.getElementById('speech').pause(); true");
    await delay(100);
    assert.equal(await evaluate('bodyLab.conversation.state'), 'speaking');
    await evaluate("document.getElementById('conversation-interrupt').click(); true");
    assert.equal(await evaluate('bodyLab.conversation.state'), 'listening');
    assert.equal(await evaluate("document.getElementById('speech').paused"), true);
    assert.equal(await evaluate('bodyLab.faceRig.weights.jaw'), 0);
    assert.equal(await evaluate('bodyLab.faceRig.weights.seal'), 1);
    await evaluate("document.getElementById('speech').play().then(()=>true)", true);
    await evaluate("document.getElementById('speech').currentTime=document.getElementById('speech').duration-.05; true");
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate("bodyLab.conversation.state==='listening'")) break;
      await delay(100);
    }
    assert.equal(await evaluate('bodyLab.conversation.state'), 'listening');
    await evaluate("document.getElementById('motion').value='Idle'; document.getElementById('motion').onchange(); true");
    assert.equal(await evaluate('bodyLab.conversation.enabled'), false);
    const actionWrist = await evaluate("bodyLab.model.getObjectByName('Hand_l').getWorldPosition(bodyLab.camera.position.clone()).toArray()");
    await evaluate("document.getElementById('action-target').value='left'; document.getElementById('action-side').value='l'; document.getElementById('action-reach').click(); document.getElementById('pause').click(); for(let frame=0;frame<10;frame++)bodyLab.actions.update(.1); true");
    assert.equal(await evaluate('bodyLab.actions.state.active.type'), 'reach');
    assert.ok(await evaluate('Number.isFinite(bodyLab.actions.state.active.result.errorMeters)'));
    const reachedWrist = await evaluate("bodyLab.model.getObjectByName('Hand_l').getWorldPosition(bodyLab.camera.position.clone()).toArray()");
    assert.ok(Math.hypot(...reachedWrist.map((value, index) => value - actionWrist[index])) > .01);
    const actionPose = await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()");
    await delay(150);
    assert.deepEqual(await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()"), actionPose);
    await evaluate("document.getElementById('full').click(); document.getElementById('action-targets').click(); true");
    await delay(200);
    const actionCapture = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', 'browser-action-reach.png'), Buffer.from(actionCapture.data, 'base64'));
    await evaluate("document.getElementById('action-stop').click(); for(let frame=0;frame<6;frame++)bodyLab.actions.update(.1); true");
    assert.equal(await evaluate('bodyLab.actions.state.last.status'), 'interrupted');
    assert.equal(await evaluate('bodyLab.actions.state.queued'), 0);
    const coordinationBones = "['Neck','Chest','UpperArm_l'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())";
    const beforeCoordinated = await evaluate(coordinationBones);
    await evaluate("document.getElementById('action-coordinated').click(); document.getElementById('pause').click(); for(let frame=0;frame<10;frame++)bodyLab.actions.update(.1); true");
    assert.equal(await evaluate('bodyLab.actions.state.active.type'), 'look_reach');
    const coordinatedPose = await evaluate(coordinationBones);
    for (let index = 0; index < coordinatedPose.length; index++) assert.notDeepEqual(coordinatedPose[index], beforeCoordinated[index]);
    await delay(150);
    assert.deepEqual(await evaluate(coordinationBones), coordinatedPose);
    const coordinatedCapture = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'combined-lab', 'browser-action-look-reach.png'), Buffer.from(coordinatedCapture.data, 'base64'));
    const originalTarget = await evaluate("bodyLab.actions.getTarget('left')");
    const pausedTarget = await evaluate('bodyLab.actions.state.active.trackedTarget');
    await evaluate("document.getElementById('action-target').onchange(); document.getElementById('target-x').value='.6'; document.getElementById('target-y').value='1.2'; document.getElementById('target-z').value='.35'; document.getElementById('target-apply').click(); true");
    assert.deepEqual(await evaluate("bodyLab.actions.getTarget('left')"), [.6, 1.2, .35]);
    await delay(100);
    assert.deepEqual(await evaluate(coordinationBones), coordinatedPose);
    assert.deepEqual(await evaluate('bodyLab.actions.state.active.trackedTarget'), pausedTarget);
    await evaluate("document.getElementById('target-x').value=''; document.getElementById('target-apply').click(); true");
    assert.deepEqual(await evaluate("bodyLab.actions.getTarget('left')"), [.6, 1.2, .35]);
    assert.match(await evaluate("document.getElementById('target-status').textContent"), /Invalid/);
    await evaluate("document.getElementById('action-stop').click(); for(let frame=0;frame<6;frame++)bodyLab.actions.update(.1); true");
    assert.equal(await evaluate('bodyLab.actions.state.last.status'), 'interrupted');
    assert.deepEqual(await evaluate(coordinationBones), beforeCoordinated);
    await evaluate("document.getElementById('target-reset').click(); true");
    assert.deepEqual(await evaluate("bodyLab.actions.getTarget('left')"), originalTarget);
    const documentRoot = await command('DOM.getDocument');
    const motionInput = await command('DOM.querySelector', { nodeId: documentRoot.root.nodeId, selector: '#motion-file' });
    const selectedBeforeImport = await evaluate('bodyLab.motion.selected');
    await command('DOM.setFileInputFiles', { nodeId: motionInput.nodeId,
      files: [path.join(__dirname, 'output', 'motion', 'pirouette-aligned-study.glb')] });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate('Boolean(bodyLab.imports?.length)')) break;
      await delay(100);
    }
    assert.equal(await evaluate('bodyLab.imports?.length'), 1, await evaluate("document.getElementById('motion-import-status').textContent"));
    assert.equal(await evaluate('bodyLab.motion.selected'), selectedBeforeImport, 'Import must not take over playback');
    assert.match(await evaluate('bodyLab.imports[0].sha256'), /^[a-f0-9]{64}$/);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Imported clip names must not overflow desktop layout');
    await evaluate("document.getElementById('motion').value=bodyLab.imports[0].clips[0]; document.getElementById('motion').onchange(); bodyLab.motion.update(1); true");
    const importedArm = await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()");
    await delay(200);
    assert.deepEqual(await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()"), importedArm);
    const importedCapture = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'motion', 'browser-retarget-study.png'), Buffer.from(importedCapture.data, 'base64'));
    await command('DOM.setFileInputFiles', { nodeId: motionInput.nodeId,
      files: [path.join(__dirname, 'source', 'motion', 'provenance.json')] });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate("document.getElementById('motion-import-status').textContent.startsWith('Import rejected:')")) break;
      await delay(100);
    }
    assert.match(await evaluate("document.getElementById('motion-import-status').textContent"), /^Import rejected:/);
    assert.equal(await evaluate('bodyLab.imports.length'), 1);
    assert.deepEqual(await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()"), importedArm);
    const selectedBeforeStudy = await evaluate('bodyLab.motion.selected');
    await evaluate("document.getElementById('load-conversation-motion').onclick()");
    assert.equal(await evaluate('bodyLab.imports.length'), 2);
    assert.equal(await evaluate('bodyLab.motion.selected'), selectedBeforeStudy);
    assert.equal(await evaluate('bodyLab.imports[1].filename'), 'conversation-calibrated.glb');
    assert.equal(await evaluate("document.getElementById('load-conversation-motion').disabled"), true);
    await evaluate("document.getElementById('motion').value=bodyLab.imports[1].clips[0]; document.getElementById('motion').onchange(); bodyLab.motion.update(4); document.getElementById('action-targets').checked=false; document.getElementById('action-targets').onchange({target:document.getElementById('action-targets')}); true");
    const capturedArm = await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()");
    await delay(200);
    assert.deepEqual(await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()"), capturedArm);
    const conversationCapture = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'motion', 'browser-conversation-study.png'), Buffer.from(conversationCapture.data, 'base64'));
    await evaluate('bodyLab.motion.update(4); true');
    assert.notDeepEqual(await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()"), capturedArm);
    await evaluate("document.getElementById('motion').value='Idle'; document.getElementById('motion').onchange(); true");
    await evaluate("document.getElementById('speech-captured-motion').click(); true");
    assert.equal(await evaluate('bodyLab.motion.speechClip'), await evaluate('bodyLab.imports[1].clips[0]'));
    await evaluate("document.getElementById('speech').currentTime=4; document.getElementById('speech').play()", true);
    await delay(200);
    assert.equal(await evaluate("document.getElementById('speech-captured-motion').disabled"), true);
    await evaluate("document.getElementById('speech').pause(); document.getElementById('speech').currentTime=4; true");
    await delay(200);
    assert.equal(await evaluate("document.getElementById('speech-captured-motion').disabled"), false);
    assert.deepEqual(await evaluate('bodyLab.motion.speechGestures'), []);
    const capturedSpeechPose = await evaluate("['UpperArm_l','Forearm_r','Thigh_l'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())");
    await evaluate("document.getElementById('speech').currentTime=7; true");
    await delay(200);
    await evaluate("document.getElementById('speech').currentTime=4; true");
    await delay(200);
    assert.deepEqual(await evaluate("['UpperArm_l','Forearm_r','Thigh_l'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())"), capturedSpeechPose);
    const speechCapture = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'motion', 'browser-captured-speech.png'), Buffer.from(speechCapture.data, 'base64'));
    await evaluate("document.getElementById('stop-speech').click(); true");
    for (const name of ['motion', 'motion1', 'motion3', 'motion4', 'motion5', 'motion6', 'motion7']) {
      await evaluate(`document.getElementById('capture-library').value=${JSON.stringify(name)}; document.getElementById('play-capture').onclick()`);
      assert.match(await evaluate("document.getElementById('capture-status').textContent"), new RegExp(`^Playing ${name} on`));
      assert.equal(await evaluate('bodyLab.motion.selected'), await evaluate('bodyLab.imports.at(-1).clips[0]'));
      assert.equal(await evaluate("document.getElementById('speech').paused"), true);
    }
    assert.equal(await evaluate('bodyLab.imports.length'), 9);
    await evaluate("document.getElementById('capture-library').value='motion3'; document.getElementById('play-capture').onclick()");
    assert.equal(await evaluate('bodyLab.imports.length'), 9, 'Replaying a capture must reuse its imported clip');
    await evaluate("document.getElementById('pause').click(); bodyLab.motion.restart(); bodyLab.motion.update(4); true");
    const libraryPose = await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()");
    await delay(200);
    assert.deepEqual(await evaluate("bodyLab.model.getObjectByName('UpperArm_l').quaternion.toArray()"), libraryPose);
    const libraryScreenshot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'motion', 'browser-more-motion3.png'), Buffer.from(libraryScreenshot.data, 'base64'));
    const wristComparisons = {};
    for (const mode of ['baseline', 'calibrated', 'whole']) {
      await evaluate(`document.getElementById('capture-mode').value='${mode}'; document.getElementById('play-capture').onclick()`);
      await evaluate("document.getElementById('pause').click(); bodyLab.motion.restart(); bodyLab.motion.update(4); true");
      wristComparisons[mode] = await evaluate("bodyLab.model.getObjectByName('Hand_l').quaternion.toArray()");
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'motion', `browser-motion3-${mode}.png`), Buffer.from(shot.data, 'base64'));
    }
    assert.notDeepEqual(wristComparisons.baseline, wristComparisons.calibrated);
    assert.equal(await evaluate('bodyLab.imports.length'), 11);
    assert.match(await evaluate("document.getElementById('capture-status').textContent"), /Pelvis and legs included/);
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await delay(200);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Imported clip names must not overflow mobile layout');
    assert.deepEqual(errors, []);
    console.log('Combined preview: built-in clips, speech, actions, real BVH-derived GLB upload, paused playback and invalid-import isolation pass; not anatomy approval.');
    return;
  }
  if (process.argv.includes('--body')) {
    await command('Page.navigate', { url: 'http://127.0.0.1:8873/preview/body-lab.html' });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate('Boolean(window.bodyLab)')) break;
      await delay(100);
    }
    assert.ok(await evaluate('Boolean(window.bodyLab)'), await evaluate("document.getElementById('status').textContent"));
    assert.equal(await evaluate('bodyLab.clips.length'), 5);
    await evaluate("document.getElementById('outfit').click(); true");
    assert.ok(await evaluate('bodyLab.outfit.garments.every(garment=>garment.visible && garment.isSkinnedMesh)'));
    assert.ok(await evaluate('bodyLab.outfit.covered.every(material=>!material.visible)'));
    await evaluate("if(document.getElementById('pause').textContent==='Pause')document.getElementById('pause').click()");
    for (const name of ['Idle', 'Listening', 'Explain', 'Wave', 'HandOpenClose']) {
      await evaluate(`document.getElementById('motion').value='${name}'; document.getElementById('motion').onchange(); bodyLab.motion.update(1); true`);
      const valid = await evaluate(`(() => {
        let bones=0, valid=true;
        bodyLab.model.updateMatrixWorld(true);
        bodyLab.model.traverse(object=>{if(object.isBone){bones++;valid&&=object.matrixWorld.elements.every(Number.isFinite)}});
        return {bones,valid};
      })()`);
      assert.equal(valid.bones, 49); assert.ok(valid.valid);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'body-lab', `browser-${name}.png`), Buffer.from(shot.data, 'base64'));
    }
    await evaluate("document.getElementById('outfit').click(); true");
    assert.ok(await evaluate('bodyLab.outfit.covered.every(material=>material.visible)'));
    await evaluate("document.getElementById('outfit-top').click(); true");
    assert.equal(await evaluate("document.getElementById('outfit').indeterminate"), true);
    assert.ok(await evaluate('bodyLab.outfit.pieces.TrainingTop.garments.every(garment=>garment.visible)'));
    assert.ok(await evaluate('bodyLab.outfit.pieces.TrainingShorts.covered.every(material=>material.visible)'));
    await evaluate("document.getElementById('outfit-shorts').click(); true");
    assert.equal(await evaluate("document.getElementById('outfit').checked"), true);
    assert.equal(await evaluate("document.getElementById('outfit').indeterminate"), false);
    await evaluate("document.getElementById('outfit').click(); true");
    assert.ok(await evaluate('bodyLab.outfit.covered.every(material=>material.visible)'));
    assert.equal(await evaluate("document.getElementById('speech').hidden"), false);
    await evaluate("document.getElementById('face-study').checked=true; document.getElementById('face-study').onchange();");
    assert.ok(await evaluate('Boolean(bodyLab.faceStudy)'), await evaluate("document.getElementById('face-study-status').textContent"));
    const playback = await command('Runtime.evaluate', {
      expression: "document.getElementById('speech').play()", awaitPromise: true, userGesture: true,
    });
    assert.ok(!playback.exceptionDetails, 'Real audio playback must start');
    await evaluate("document.getElementById('pause').click(); true");
    assert.equal(await evaluate("document.getElementById('speech').paused"), true);
    assert.equal(await evaluate("document.getElementById('pause').textContent"), 'Play');
    await evaluate("document.getElementById('pause').click(); true");
    await delay(100);
    assert.equal(await evaluate("document.getElementById('speech').paused"), false);
    await evaluate("document.getElementById('pause').click(); true");
    await evaluate("document.getElementById('speech').currentTime=2; true");
    await delay(200);
    const speechPose = await evaluate('bodyLab.motion.weights');
    const facePose = await evaluate('bodyLab.faceStudy.rig.weights');
    assert.ok(await evaluate(`(async()=>{
      const {prepareCues,sampleArticulationSpeech}=await import('./articulation-speech.js');
      const cues=await (await fetch('../output/speech-sample.json')).json();
      const expected=sampleArticulationSpeech(prepareCues(cues.cues),document.getElementById('speech').currentTime);
      return Object.entries(expected).every(([name,value])=>Math.abs(bodyLab.faceStudy.rig.weights[name]-value)<1e-8);
    })()`));
    assert.ok(speechPose.Explain > 0);
    await delay(100);
    assert.deepEqual(await evaluate('bodyLab.motion.weights'), speechPose);
    assert.deepEqual(await evaluate('bodyLab.faceStudy.rig.weights'), facePose);
    await evaluate("document.getElementById('speech').currentTime=4; true");
    await delay(150);
    await evaluate("document.getElementById('speech').currentTime=2; true");
    await delay(150);
    assert.deepEqual(await evaluate('bodyLab.faceStudy.rig.weights'), facePose);
    assert.deepEqual(await evaluate('bodyLab.motion.weights'), speechPose);
    const synchronized = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'body-lab', 'browser-face-body-timing.png'), Buffer.from(synchronized.data, 'base64'));
    await evaluate("document.getElementById('stop-speech').click(); true");
    assert.equal(await evaluate('bodyLab.faceStudy.rig.weights.jaw'), 0);
    assert.equal(await evaluate('bodyLab.faceStudy.rig.weights.seal'), 1);
    await evaluate("document.getElementById('face-study').checked=false; true");
    assert.equal(await evaluate('bodyLab.motion.weights.HandOpenClose'), 1);
    await evaluate("document.getElementById('left-hand').value='point'; document.getElementById('left-hand').onchange(); true");
    await delay(100);
    const fingers = await evaluate("['Finger2_1_l','Finger3_1_l','Finger3_1_r'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())");
    await delay(100);
    assert.deepEqual(await evaluate("['Finger2_1_l','Finger3_1_l','Finger3_1_r'].map(name=>bodyLab.model.getObjectByName(name).quaternion.toArray())"), fingers);
    assert.ok(fingers.every(rotation => rotation.every(Number.isFinite)));
    await evaluate("document.getElementById('hands').click(); true");
    const handShot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'body-lab', 'browser-hand-point.png'), Buffer.from(handShot.data, 'base64'));
    await evaluate("document.getElementById('left-close').click(); true");
    const detailShot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'body-lab', 'browser-hand-detail.png'), Buffer.from(detailShot.data, 'base64'));
    for (const side of ['left', 'right']) {
      for (const pose of ['open', 'curl']) {
        await evaluate(`document.getElementById('${side}-hand').value='${pose}'; document.getElementById('${side}-hand').onchange(); document.getElementById('${side}-close').click(); true`);
        const poseShot = await command('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(__dirname, 'output', 'body-lab', `browser-${side}-${pose}.png`), Buffer.from(poseShot.data, 'base64'));
      }
    }
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    assert.deepEqual(errors, []);
    console.log('Body lab: five clips, 49 finite bones, speech-clock pause/restore, mobile layout and screenshots pass; not anatomy/contact approval.');
    return;
  }
  if (process.argv.includes('--articulation')) {
    await command('Page.navigate', { url: 'http://127.0.0.1:8873/preview/articulation.html' });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate('Boolean(window.articulationPreview)')) break;
      await delay(100);
    }
    assert.ok(await evaluate('Boolean(window.articulationPreview)'), await evaluate("document.getElementById('status').textContent"));
    assert.equal(await evaluate('articulationPreview.rig.jaw.isBone'), true);
    await evaluate('document.getElementById("auto-blink").checked=false; document.getElementById("auto-blink").dispatchEvent(new Event("change"))');
    if (process.argv.includes('--appearance')) {
      await evaluate('document.getElementById("gaze").checked=false; articulationPreview.gaze.reset(); document.getElementById("front").click()');
      for (const style of ['short01','short02','short03','short04']) {
        await evaluate(`document.getElementById('hair-style').value='${style}'; document.getElementById('hair-style').onchange()`);
        assert.equal(await evaluate('articulationPreview.appearance.style'),style);
        const bounds=await evaluate(`(() => {
          let vertices=0,triangles=0,valid=true;
          articulationPreview.appearance.hair.traverse(object=>{
            if(!object.isMesh)return;
            vertices+=object.geometry.attributes.position.count;
            triangles+=(object.geometry.index?.count??object.geometry.attributes.position.count)/3;
            valid&&=object.material.alphaTest===.35 && !object.material.transparent && object.material.depthWrite;
          });
          return {vertices,triangles,valid};
        })()`);
        assert.ok(bounds.vertices>500 && bounds.triangles<5000 && bounds.valid);
        await delay(300);
        const shot=await command('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(__dirname,'output','appearance',`browser-${style}.png`),Buffer.from(shot.data,'base64'));
      }
      await evaluate("document.getElementById('hair-style').value='short01'; document.getElementById('hair-style').onchange()");
      await evaluate('document.getElementById("portrait").click()');
      await delay(300);
      const quarter=await command('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(path.join(__dirname,'output','appearance','browser-hair-quarter.png'),Buffer.from(quarter.data,'base64'));
      await evaluate("document.getElementById('anatomy').click()");
      assert.equal(await evaluate('articulationPreview.appearance.hair.visible'),false);
      await evaluate("document.getElementById('anatomy').click()");
      assert.equal(await evaluate('articulationPreview.appearance.hair.visible'),true);
      await evaluate("Promise.all([articulationPreview.appearance.setHair('short03'),articulationPreview.appearance.setHair('none')])");
      assert.equal(await evaluate('articulationPreview.appearance.style'),'none');
      assert.equal(await evaluate('articulationPreview.appearance.hair'),null);
      await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
      assert.deepEqual(errors,[]);
      console.log('Appearance browser passed: four styles, alpha cutouts, anatomy toggle, selection race and mobile layout.');
      return;
    }
    if (process.argv.includes('--blink')) {
      if (process.argv.includes('--without-eyes')) await evaluate('articulationPreview.gaze.eyes.forEach(({object})=>object.visible=false)');
      await evaluate(`document.getElementById('gaze').checked=false; articulationPreview.gaze.reset(); articulationPreview.camera.position.set(0,.465,.4); articulationPreview.orbit.target.set(0,.465,.13); articulationPreview.orbit.update(); articulationPreview.rig.set({jaw:.4,seal:.3}); window.blinkJaw=articulationPreview.rig.jaw.quaternion.clone()`);
      for (const amount of (process.argv.includes('--closed-only') ? [1] : [0,.25,.5,.75,1])) {
        await evaluate(`articulationPreview.blink.set(${amount}); document.getElementById('blink-amount').value=${amount}`);
        await delay(300);
        const shot=await command('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(__dirname,'output','articulation',`browser-blink-${amount}.png`),Buffer.from(shot.data,'base64'));
      }
      assert.ok(await evaluate('articulationPreview.rig.jaw.quaternion.equals(blinkJaw) && articulationPreview.rig.weights.seal===.3'));
      await evaluate('articulationPreview.blink.set(0); document.getElementById("blink-once").click()');
      await delay(800);
      assert.equal(await evaluate('articulationPreview.blink.amount'),0);
      assert.deepEqual(errors,[]);
      console.log('Blink browser passed: progressive shapes, jaw independence, single-blink reset; captures saved.');
      return;
    }
    if (process.argv.includes('--presentation')) {
      await evaluate('document.getElementById("gaze").checked=false; articulationPreview.gaze.reset(); document.getElementById("front").click()');
      for (const portrait of [false,true]) {
        await evaluate(`document.getElementById('portrait-lighting').checked=${portrait}; document.getElementById('portrait-lighting').dispatchEvent(new Event('change'))`);
        await delay(300);
        const shot = await command('Page.captureScreenshot', {format:'png'});
        fs.writeFileSync(path.join(__dirname,'output','articulation',`browser-${portrait?'portrait':'diagnostic'}-lighting.png`),Buffer.from(shot.data,'base64'));
      }
      const gazeResult = await evaluate(`(() => {
        const {gaze,rig}=articulationPreview;
        const before=gaze.eyes.map(({object})=>object.position.toArray());
        const jaw=rig.jaw.quaternion.clone();
        const target=rig.jaw.position.clone().set(.4,.5,1.2);
        for(let frame=0;frame<120;frame++) gaze.update(target,1/60);
        const angles=gaze.eyes.map(({object,rest})=>object.quaternion.angleTo(rest));
        const fixed=gaze.eyes.every(({object},index)=>object.position.toArray().every((value,axis)=>value===before[index][axis]));
        const jawFixed=rig.jaw.quaternion.equals(jaw);
        gaze.reset();
        return {angles,fixed,jawFixed,reset:gaze.eyes.every(({object,rest})=>object.quaternion.equals(rest))};
      })()`);
      assert.ok(gazeResult.angles.every(angle=>angle>.01 && angle<=.120001));
      assert.ok(gazeResult.fixed && gazeResult.jawFixed && gazeResult.reset);
      for (const side of [0,1]) {
        await evaluate(`(() => {
          document.getElementById('gaze').checked=true;
          const stage=document.getElementById('stage'), bounds=stage.getBoundingClientRect();
          stage.dispatchEvent(new PointerEvent('pointermove',{clientX:bounds.left+bounds.width*${side},clientY:bounds.top+bounds.height*.5}));
        })()`);
        await delay(500);
        const shot = await command('Page.captureScreenshot', {format:'png'});
        fs.writeFileSync(path.join(__dirname,'output','articulation',`browser-gaze-${side?'right':'left'}.png`),Buffer.from(shot.data,'base64'));
      }
      assert.deepEqual(errors,[]);
      console.log('Presentation browser passed: lighting captures, bounded eye rotations, fixed pivots and jaw independence.');
      return;
    }
    const tongueMotion = await evaluate(`(() => {
      const { model, rig } = articulationPreview;
      let tongue;
      model.traverse(object => { if (object.isSkinnedMesh && object.morphTargetDictionary?.TongueTipLift !== undefined) tongue = object; });
      if (!tongue) throw new Error('Skinned tongue morphs are missing');
      const sample = () => Array.from({length:tongue.geometry.attributes.position.count}, (_,index) => {
        const point=rig.jaw.position.clone(); tongue.getVertexPosition(index,point); return point.toArray();
      });
      rig.set({jaw:.5}); const before=sample(); const jaw=rig.jaw.quaternion.toArray();
      rig.set({jaw:.5,tongueLift:1,tongueRetract:1}); const after=sample();
      const distances=before.map((point,index)=>Math.hypot(...point.map((value,axis)=>value-after[index][axis])));
      const jawUnchanged=rig.jaw.quaternion.toArray().every((value,index)=>Math.abs(value-jaw[index])<1e-10);
      rig.set({});
      return {maximum:Math.max(...distances),minimum:Math.min(...distances),jawUnchanged};
    })()`);
    assert.ok(tongueMotion.maximum > .002 && tongueMotion.maximum < .004);
    assert.ok(tongueMotion.minimum < 1e-7);
    assert.equal(tongueMotion.jawUnchanged, true);
    if (process.argv.includes('--speech')) {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await evaluate('Boolean(articulationPreview.speech)')) break;
        await delay(100);
      }
      assert.ok(await evaluate('Boolean(articulationPreview.speech)'), await evaluate('document.getElementById("art-speech-state").textContent'));
      await evaluate('articulationPreview.rig.set({jaw:.3,smile:.4,tongueLift:.2}); window.savedSpeechWeights={...articulationPreview.rig.weights}; document.getElementById("close").click()');
      const playback = await command('Runtime.evaluate', {expression:'document.getElementById("art-speech-audio").play().then(()=>{const audio=document.getElementById("art-speech-audio"); const started=!audio.paused && articulationPreview.speech.active; audio.pause(); return started})',userGesture:true,awaitPromise:true,returnByValue:true});
      assert.equal(playback.result?.value, true);
      await evaluate('document.getElementById("art-speech-audio").pause(); document.getElementById("art-speech-audio").currentTime=2.15');
      await delay(500);
      assert.ok(await evaluate('articulationPreview.rig.weights.jaw>0 && articulationPreview.speech.active'));
      const speaking = await command('Page.captureScreenshot', {format:'png'});
      fs.writeFileSync(path.join(__dirname,'output','articulation','browser-speaking.png'),Buffer.from(speaking.data,'base64'));
      await evaluate(`fetch('../output/speech-sample.json').then(response=>response.json()).then(sample=>{
        const cue=sample.cues.find(cue=>cue.viseme===14);
        if(!cue) throw new Error('Sample has no L cue');
        document.getElementById('art-speech-audio').currentTime=cue.time;
      })`);
      await delay(300);
      assert.ok(await evaluate('Math.abs(articulationPreview.rig.weights.tongueLift-.85)<.001'));
      await evaluate('document.getElementById("art-speech-stop").click()');
      assert.ok(await evaluate('Object.entries(savedSpeechWeights).every(([name,value])=>articulationPreview.rig.weights[name]===value)'));
      assert.equal(await evaluate('document.getElementById("art-speech-audio").currentTime'),0);
      const advancing = await command('Runtime.evaluate', {expression:'document.getElementById("art-speech-audio").play().then(()=>new Promise(resolve=>{const audio=document.getElementById("art-speech-audio"); let attempts=0; const poll=()=>{if(audio.currentTime>.05 || ++attempts>=50) resolve({time:audio.currentTime,paused:audio.paused,ended:audio.ended,duration:audio.duration,state:document.getElementById("art-speech-state").textContent}); else setTimeout(poll,100)}; poll()}))',userGesture:true,awaitPromise:true,returnByValue:true});
      assert.ok(advancing.result?.value?.time > .05, JSON.stringify(advancing));
      await evaluate('document.getElementById("art-jaw").value=.2; document.getElementById("art-jaw").dispatchEvent(new Event("input"))');
      assert.ok(await evaluate('!articulationPreview.speech.active && document.getElementById("art-speech-audio").paused && articulationPreview.rig.weights.jaw===.2'));
      assert.ok(await evaluate('Object.entries(articulationPreview.rig.weights).every(([name,value])=>Math.abs(Number(document.getElementById(`art-${name}`).value)-value)<.006)'));
      assert.deepEqual(errors, []);
      console.log('Articulation speech browser passed: playback, paused seeking, restore and manual takeover.');
      return;
    }
    if (process.argv.includes('--interior-review')) {
      await evaluate("document.getElementById('close').click(); articulationPreview.rig.set({jaw:.25,pucker:1})");
      for (const name of ['UpperDentalArch', 'LowerDentalArch', 'Tongue']) {
        await evaluate(`articulationPreview.model.getObjectByName('${name}').visible=false`);
        await delay(500);
        const shot = await command('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(__dirname, 'output', 'articulation', `without-${name}.png`), Buffer.from(shot.data, 'base64'));
        await evaluate(`articulationPreview.model.getObjectByName('${name}').visible=true`);
      }
      return;
    }
    const movement = await evaluate(`(() => {
      const {model,rig}=articulationPreview;
      const sample=name=>{let mesh;model.getObjectByName(name).traverse(object=>{if(!mesh&&object.isSkinnedMesh)mesh=object;});const point=mesh.position.clone();mesh.getVertexPosition(0,point);return mesh.localToWorld(point).toArray();};
      rig.set({});
      const upperBefore=sample('UpperDentalArch'),lowerBefore=sample('LowerDentalArch');
      const pivot=rig.jaw.getWorldPosition(rig.jaw.position.clone()).toArray();
      rig.set({jaw:1});
      const upperAfter=sample('UpperDentalArch'),lowerAfter=sample('LowerDentalArch');
      rig.set({jaw:1,seal:1});
      return {upperBefore,lowerBefore,pivot,upperAfter,lowerAfter,lowerSealed:sample('LowerDentalArch')};
    })()`);
    const distance = (first, second) => Math.hypot(...first.map((value, index) => value - second[index]));
    assert.ok(distance(movement.upperBefore, movement.upperAfter) < 1e-6);
    assert.ok(distance(movement.lowerBefore, movement.lowerAfter) > .002);
    assert.ok(Math.abs(distance(movement.lowerBefore, movement.pivot) - distance(movement.lowerAfter, movement.pivot)) < 1e-6);
    assert.ok(distance(movement.lowerAfter, movement.lowerSealed) < 1e-6);
    assert.ok(movement.lowerAfter[1] < movement.lowerBefore[1], 'Opening must lower the mandibular arch, not raise it.');
    if (process.argv.includes('--metrics-only')) {
      console.log(JSON.stringify(movement));
      console.log(await evaluate(`(() => {
        const {model,rig}=articulationPreview; rig.set({jaw:.25,pucker:1});
        const mesh=rig.meshes[0], attribute=mesh.geometry.attributes.position;
        let closest=0, error=Infinity;
        for(let index=0;index<attribute.count;index++) {
          const distance=Math.hypot(attribute.getX(index),attribute.getY(index)-.39157617,attribute.getZ(index)-.15675722);
          if(distance<error){closest=index;error=distance;}
        }
        const point=mesh.position.clone();mesh.getVertexPosition(closest,point);mesh.localToWorld(point);
        return {rim:point.toArray(),error,jaw:rig.jaw.quaternion.toArray()};
      })()`));
      return;
    }
    await evaluate("document.getElementById('close').click()");
    for (const [name, pose] of Object.entries({ neutral: {}, open: { jaw: 1 }, seal: { jaw: .5, seal: 1 }, 'closed-smile': { jaw: .25, seal: 1, smile: .7 }, round: { jaw: .25, pucker: .7 }, 'round-full': { jaw: .25, pucker: 1 }, 'round-extreme': { jaw: 1, pucker: 1 }, 'seal-extreme': { jaw: 1, seal: 1 } })) {
      await evaluate(`articulationPreview.rig.set(${JSON.stringify(pose)})`);
      await evaluate(`Object.entries(articulationPreview.rig.weights).forEach(([name,value])=>document.getElementById('art-'+name).value=value)`);
      await delay(500);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'articulation', `browser-${name}.png`), Buffer.from(shot.data, 'base64'));
    }
    for (const [name, pose] of Object.entries({ seal: { jaw: .5, seal: 1 }, 'closed-smile': { jaw: .25, seal: 1, smile: .7 }, round: { jaw: .25, pucker: 1 }, 'round-extreme': { jaw: 1, pucker: 1 } })) {
      await evaluate(`articulationPreview.rig.set(${JSON.stringify(pose)}); articulationPreview.camera.position.set(.27,.395,.28); articulationPreview.orbit.update()`);
      await evaluate(`Object.entries(articulationPreview.rig.weights).forEach(([name,value])=>document.getElementById('art-'+name).value=value)`);
      await delay(500);
      const shot = await command('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, 'output', 'articulation', `browser-${name}-quarter.png`), Buffer.from(shot.data, 'base64'));
    }
    await evaluate("document.getElementById('close').click()");
    await evaluate('articulationPreview.rig.set({jaw:.5}); window.jawBeforeSeal=articulationPreview.rig.jaw.quaternion.toArray()');
    await evaluate('articulationPreview.rig.set({jaw:.5,seal:1})');
    assert.ok(await evaluate('articulationPreview.rig.jaw.quaternion.toArray().every((value,index)=>Math.abs(value-jawBeforeSeal[index])<1e-10)'));
    assert.ok(await evaluate("articulationPreview.rig.meshes.every(mesh=>mesh.morphTargetInfluences[mesh.morphTargetDictionary.LipSeal_1]===1)"));
    await evaluate("document.getElementById('anatomy').click(); articulationPreview.rig.set({jaw:1})");
    await delay(500);
    const anatomy = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'articulation', 'browser-anatomy.png'), Buffer.from(anatomy.data, 'base64'));
    await evaluate('articulationPreview.rig.set({jaw:1,tongueLift:1,tongueRetract:1}); Object.entries(articulationPreview.rig.weights).forEach(([name,value])=>document.getElementById("art-"+name).value=value)');
    await delay(500);
    const tongueShot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'articulation', 'browser-tongue.png'), Buffer.from(tongueShot.data, 'base64'));
    await evaluate("document.getElementById('stop').click()");
    assert.ok(await evaluate('Object.values(articulationPreview.rig.weights).every(value=>value===0)'));
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    assert.deepEqual(errors, []);
    console.log('Articulation browser passed: skinned rig, independent lip seal, reset, mobile layout; visual captures saved.');
    return;
  }
  if (process.argv.includes('--review')) {
    await command('Page.navigate', { url: 'http://127.0.0.1:8873/preview/review.html' });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate('Boolean(window.headReview)')) break;
      await delay(100);
    }
    assert.ok(await evaluate('Boolean(window.headReview)'), await evaluate("document.getElementById('status').textContent"));
    assert.ok(await evaluate('headReview.inventory.triangles > 0'));
    assert.ok(await evaluate("headReview.inventory.morphNames.includes('Blink')"));
    assert.equal(await evaluate("headReview.inventory.morphNames.includes('jawOpen')"), false);
    await evaluate("document.getElementById('surface').value='clay'; document.getElementById('surface').dispatchEvent(new Event('change')); document.querySelector('[data-view=quarter]').click()");
    const screenshot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'head-review.png'), Buffer.from(screenshot.data, 'base64'));
    await evaluate("document.getElementById('surface').value='original'; document.getElementById('surface').dispatchEvent(new Event('change')); document.querySelector('[data-view=side]').click()");
    await evaluate("document.getElementById('revision').value='head-v2'; document.getElementById('revision').dispatchEvent(new Event('change'))");
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await evaluate("document.getElementById('status').textContent.startsWith('head-v2/')")) break;
      await delay(100);
    }
    assert.ok(await evaluate("document.getElementById('status').textContent.startsWith('head-v2/')"));
    assert.deepEqual(await evaluate('headReview.inventory.morphNames'), []);
    await evaluate("document.querySelector('[data-view=front]').click()");
    await delay(500);
    const revisionImage = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'head-v2', 'browser-front.png'), Buffer.from(revisionImage.data, 'base64'));
    await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    assert.deepEqual(errors, []);
    console.log('Head review passed: source geometry, inventory, view/surface controls, mobile width and no browser exceptions.');
    return;
  }
  await command('Page.navigate', { url: 'http://127.0.0.1:8873/preview/' });
  let ready = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    ready = await evaluate('Boolean(window.characterPreview?.faceRig)');
    if (ready) break;
    await delay(100);
  }
  assert.ok(ready, `Rig did not load: ${errors.join(', ')}`);
  await evaluate("document.getElementById('motion').checked=false; document.getElementById('follow').checked=false; document.getElementById('human').click(); document.getElementById('face-front').click()");
  if (process.argv.includes('--speech')) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate("!document.getElementById('speech-start').disabled")) break;
      await delay(100);
    }
    assert.equal(await evaluate("document.getElementById('speech-start').disabled"), false);
    const playback = await command('Runtime.evaluate', { expression: "document.getElementById('speech-audio').play().then(()=>true)", userGesture: true, awaitPromise: true, returnByValue: true });
    assert.equal(playback.result?.value, true, JSON.stringify(playback));
    await delay(800);
    assert.ok(await evaluate("document.getElementById('speech-audio').currentTime > 0"));
    await evaluate("document.getElementById('speech-audio').pause(); document.getElementById('speech-audio').currentTime=2.15");
    await delay(300);
    assert.ok(await evaluate('characterPreview.faceRig.weights.jawOpen > 0'), JSON.stringify(await evaluate("({time:document.getElementById('speech-audio').currentTime,state:document.getElementById('speech-state').textContent,weights:characterPreview.faceRig.weights})")));
    const speaking = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', 'face-speaking.png'), Buffer.from(speaking.data, 'base64'));
    await evaluate("document.getElementById('speech-stop').click()");
    assert.equal(await evaluate('characterPreview.faceRig.weights.jawOpen'), 0);
    assert.equal(await evaluate("document.getElementById('speech-audio').currentTime"), 0);
    assert.deepEqual(errors, []);
    console.log('Speech browser passed: audio playback, paused seeking, mouth animation and stop/reset.');
    return;
  }
  const poses = process.argv.includes('--mouth') ? ['Neutral', 'Open / AA'] : ['Neutral', 'Open / AA', 'Round / OO', 'Closed / M', 'Happy', 'Concerned'];
  for (const pose of poses) {
    await evaluate(`Array.from(document.querySelectorAll('#face-poses button')).find(button=>button.textContent===${JSON.stringify(pose)}).click()`);
    await delay(250);
    const screenshot = await command('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'output', `face-${pose.split(' ')[0].toLowerCase()}.png`), Buffer.from(screenshot.data, 'base64'));
  }
  if (!process.argv.includes('--mouth')) assert.equal(await evaluate("characterPreview.faceRig.weights.browConcern"), .65);
  assert.equal(await evaluate('characterPreview.faceRig.dentition.upper.children.length'), 10);
  await evaluate('characterPreview.faceRig.set({jawOpen:1}); characterPreview.faceRig.update()');
  assert.ok(await evaluate('characterPreview.faceRig.dentition.lower.rotation.x > 0'));
  await delay(250);
  const fullJaw = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'output', 'face-jaw-full.png'), Buffer.from(fullJaw.data, 'base64'));
  await evaluate('characterPreview.camera.position.set(.34,.435,.70); characterPreview.controls.update()');
  await delay(250);
  const angledJaw = await command('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'output', 'face-jaw-angle.png'), Buffer.from(angledJaw.data, 'base64'));
  await evaluate("document.getElementById('face-front').click()");
  await evaluate('characterPreview.faceRig.set({jawOpen:1,mouthClose:1}); characterPreview.faceRig.update()');
  assert.equal(await evaluate('characterPreview.faceRig.dentition.lower.rotation.x'), 0);
  await evaluate("Array.from(document.querySelectorAll('#face-poses button')).find(button=>button.textContent==='Neutral').click()");
  assert.ok(await evaluate('Object.values(characterPreview.faceRig.weights).every(value=>value===0)'));
  await command('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await command('Page.reload');
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await evaluate('Boolean(window.characterPreview?.faceRig)')) break;
    await delay(100);
  }
  assert.ok(await evaluate('Boolean(window.characterPreview?.faceRig)'));
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
  assert.equal(await evaluate("document.getElementById('motion').checked"), false);
  assert.deepEqual(errors, []);
  console.log('Browser passed: model loading, poses, teeth, jaw closure, reset, mobile width and reduced motion. Screenshots saved in output/.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  socket?.close(); browser?.kill(); server.kill();
  console.log(`Temporary browser profile retained at ${profile}`);
});
