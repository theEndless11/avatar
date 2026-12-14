const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const previewPort = Number(process.env.ASTER_PORT || 8873);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'female-progress-'));
const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs')], { windowsHide: true, stdio: 'ignore' });
let browser, socket;

async function main() {
  browser = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'],
    { windowsHide: true, stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 150 && !fs.existsSync(portFile); attempt++) await delay(100);
  if (!fs.existsSync(portFile)) throw new Error('Chrome did not start');
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]); } catch {}
    if (port > 0) break;
    await delay(100);
  }
  if (!port) throw new Error('Chrome debugging port unavailable');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    const task = pending.get(message.id);
    if (task) {
      clearTimeout(task.timer);
      pending.delete(message.id);
      if (message.error) task.reject(new Error(JSON.stringify(message.error)));
      else task.resolve(message.result);
    }
  };
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 120000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  await command('Emulation.setDeviceMetricsOverride', { width: 640, height: 640, deviceScaleFactor: 1, mobile: false });
  const variant = process.argv.includes('--variant');
  if (process.argv.includes('--check-fit')) {
    await command('Emulation.setDeviceMetricsOverride', {width:1200,height:920,deviceScaleFactor:1,mobile:false});
    await command('Page.navigate', {url: `http://127.0.0.1:${previewPort}/preview/fit.html`});
    async function waitFor(expression) {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate(expression)) return;
        await delay(200);
      }
      throw new Error('Page check failed ' + expression + ' ' + await evaluate("document.getElementById('status')?.textContent"));
    }
    await waitFor("document.getElementById('glb')?.disabled === false");
    await evaluate("document.getElementById('original').click(); document.getElementById('fitted').click(); true");
    const {root} = await command('DOM.getDocument');
    const {nodeId} = await command('DOM.querySelector',{nodeId:root.nodeId,selector:'#portrait-file'});
    await command('DOM.setFileInputFiles',{nodeId,files:[path.join(__dirname,'preview/fit-reference.png')]});
    await waitFor("document.getElementById('status')?.textContent === 'Photo fit ready'");
    console.log(await evaluate("document.getElementById('report').textContent"));
    const shot = await command('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(__dirname,'output/female-lab/fit-tool.png'),Buffer.from(shot.data,'base64'));
    await evaluate("document.getElementById('viewer').click(); true");
    await waitFor('Boolean(window.femaleLab?.speechTimingVerified)');
    await evaluate("document.getElementById('speak-now').click(); true");
    await waitFor("femaleLab.performanceLayer.active && femaleLab.performance.state.jaw > .05");
    console.log('Uploaded portrait reached speech playback');
    return;
  }
  if (process.argv.includes('--detect-fit')) {
    await command('Page.navigate', { url: `http://127.0.0.1:${previewPort}/preview/fit-reference.png` });
    await delay(500);
    const data = await evaluate(`(async () => {
      const {detectFace} = await import('/preview/face-detector.js');
      const results = {};
      for (const name of ['reference','base'${process.argv.includes('--fitted') ? ",'fitted'" : ''}]) {
        const image = new Image();
        image.src = name === 'reference' ? '/preview/fit-reference.png' : '/output/female-lab/fit-' + name + '.png';
        await image.decode();
        results[name] = (await detectFace(image)).map(point => [point.x,point.y,point.z].map(value => +value.toFixed(6)));
      }
      return results;
    })()`);
    fs.writeFileSync(path.join(__dirname, 'output/female-lab/fit-detections.json'), JSON.stringify(data));
    console.log(Object.keys(data), data.reference.length);
    return;
  }
  if (process.argv.includes('--check-player')) {
    const page = process.argv.includes('--fitted') ? 'portrait-player' : 'coordinated-player';
    await command('Page.navigate', { url: `http://127.0.0.1:${previewPort}/output/female-lab/${page}.html` });
    for (let attempt = 0; attempt < 50; attempt++) {
      if (await evaluate("Boolean(document.querySelector('video'))")) break;
      await delay(100);
    }
    console.log(await evaluate(`(async () => {
      const video = document.querySelector('video');
      await video.play();
      await new Promise(resolve => setTimeout(resolve, 750));
      if (video.currentTime <= 0 || video.videoWidth !== 640 || Math.abs(video.duration - 12.175) > .06) {
        throw new Error('Unexpected playback or dimensions');
      }
      return { width: video.videoWidth, duration: video.duration, played: video.currentTime };
    })()`));
    return;
  }
  const query = new URLSearchParams();
  if (process.argv.includes('--fit-base')) query.set('studio','1');
  if (process.argv.includes('--fitted')) query.set('fit','reference');
  if (process.argv.includes('--match')) {
    query.set('inspectExport','1');
    query.set('smooth','1');
  }
  if (process.argv.includes('--frames') || process.argv.includes('--review')) query.set('smooth', '1');
  if (variant) query.set('identity', 'variant');
  if (process.argv.includes('--studio') || process.argv.includes('--lighting-review') || process.argv.includes('--lip-review')
      || (process.argv.includes('--frames') && !process.argv.includes('--brisk'))) query.set('studio', '1');
  await command('Page.navigate', { url: `http://127.0.0.1:${previewPort}/preview/female-lab.html?${query}` });
  let ready = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await evaluate('Boolean(window.femaleLab?.speechTimingVerified)')) { ready = true; break; }
    await delay(200);
  }
  if (!ready) throw new Error('Verified speech preview did not load: ' + await evaluate("document.getElementById('status')?.textContent + ' / ' + document.getElementById('speech-status')?.textContent"));
  if (process.argv.includes('--fit-base')) {
    const png = await evaluate(`(() => {
      const {model,renderer,scene,camera,reset} = femaleLab;
      renderer.setAnimationLoop(null);
      reset();
      model.getObjectByName('Female_Hair').visible = false;
      camera.position.set(0,1.54,.68);
      camera.lookAt(0,1.54,0);
      camera.aspect=1;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(768,768);
      renderer.render(scene,camera);
      return renderer.domElement.toDataURL();
    })()`);
    const filename = process.argv.includes('--fitted') ? 'fit-fitted.png' : 'fit-base.png';
    fs.writeFileSync(path.join(__dirname, 'output/female-lab',filename), Buffer.from(png.split(',')[1],'base64'));
    return;
  }
  await evaluate(`femaleLab.reset(); document.getElementById('face-view').click(); document.getElementById('presentation').click(); true`);
  let settled = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await evaluate(`Math.abs(femaleLab.controls.target.y-${variant ? 1.575 : 1.53})<.00001`)) { settled = true; break; }
    await delay(100);
  }
  if (!settled) throw new Error('Camera did not settle');
  if (process.argv.includes('--fitted')) await evaluate("document.getElementById('reference-view').click(); true");
  if (process.argv.includes('--angles')) {
    const folder = path.join(__dirname, 'output/female-lab/hair-angles');
    fs.mkdirSync(folder, {recursive:true});
    await evaluate("femaleLab.renderer.setAnimationLoop(null); document.getElementById('match-smile').click(); true");
    const views = [0,-38,-90,145,180,90];
    console.log(await evaluate(`(() => {
      const {model} = femaleLab;
      const hair = model.getObjectByName('HoneyPonytail');
      const head = model.getObjectByName('head');
      const base = head.quaternion.clone();
      const sample = () => {
        model.updateMatrixWorld(true);
        hair.skeleton.update();
        return [0, hair.geometry.attributes.position.count - 1].map(index =>
          hair.localToWorld(hair.getVertexPosition(index,head.position.clone())));
      };
      const rest = sample();
      head.rotateX(.09);
      const pose = sample();
      head.quaternion.copy(base);
      const headTravel = pose[0].distanceTo(rest[0]);
      const tipTravel = pose[1].distanceTo(rest[1]);
      if (headTravel < .001 || tipTravel > .0001 || rest[1].z < .11) throw new Error('Ponytail anchoring failed');
      return { headTravel, tipTravel, tipDepth: rest[1].z };
    })()`));
    for (const angle of views) {
      const png = await evaluate(`(() => {
        const {camera, renderer, model, performance, scene} = femaleLab;
        for (let frame = 0; frame < 15; frame++) performance.update(.05, 1);
        const radians = ${angle} * Math.PI / 180;
        camera.fov = 24;
        camera.position.set(1.58*Math.sin(radians),1.47,.04+1.58*Math.cos(radians));
        camera.lookAt(0,1.38,.04);
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(1);
        renderer.setSize(640,640);
        model.updateMatrixWorld(true);
        renderer.render(scene,camera);
        return renderer.domElement.toDataURL();
      })()`);
      fs.writeFileSync(path.join(folder, angle+'.png'), Buffer.from(png.split(',')[1],'base64'));
    }
    fs.writeFileSync(path.join(folder,'index.html'), `<!doctype html><meta name="viewport" content="width=device-width"><title>Over-shoulder ponytail</title><style>body{background:#171819;color:white;font:16px system-ui;margin:2%}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr));gap:12px}img{width:100%}a{color:#9ee9d9}</style><h1>Over-shoulder ponytail</h1><p><a href="../../../preview/female-lab.html?fit=reference">Open live avatar</a></p><main>${views.map(angle=>'<img alt="Camera angle '+angle+' degrees" src="'+angle+'.png">').join('')}</main>`);
    return;
  }
  if (process.argv.includes('--match')) {
    const png = await evaluate(`(() => {
      const {renderer,scene,camera,performance,model} = femaleLab;
      renderer.setAnimationLoop(null);
      renderer.setPixelRatio(1);
      renderer.setSize(864,864);
      document.getElementById('match-smile').click();
      for (let frame = 0; frame < 20; frame++) performance.update(.05, 1);
      model.updateMatrixWorld(true);
      renderer.render(scene,camera);
      return renderer.domElement.toDataURL();
    })()`);
    const folder = path.join(__dirname,'output/female-lab');
    fs.writeFileSync(path.join(folder,'portrait-match.png'), Buffer.from(png.split(',')[1],'base64'));
    const exported = await evaluate(`new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(new Blob([window.exportedPortrait]));
    })`);
    fs.writeFileSync(path.join(folder,'portrait-textured.glb'), Buffer.from(exported.split(',')[1],'base64'));
    return;
  }
  if (process.argv.includes('--controls')) {
    console.log(await evaluate(`(async () => {
      const speech = document.getElementById('speech');
      const reply = document.getElementById('speak-now');
      const pace = document.getElementById('pace');
      const until = async predicate => {
        const deadline = performance.now() + 3500;
        while (!predicate()) {
          if (performance.now() > deadline) throw new Error('Timed out on ' + predicate.toString());
          await new Promise(resolve => requestAnimationFrame(resolve));
        }
      };
      reply.click();
      await until(() => femaleLab.performanceLayer.active && speech.currentTime > .3);
      const pausedAt = speech.currentTime;
      reply.click();
      await until(() => speech.paused && !femaleLab.performanceLayer.active);
      pace.value = '1.4';
      pace.dispatchEvent(new Event('change'));
      reply.click();
      await until(() => femaleLab.performanceLayer.active && speech.currentTime > pausedAt + .25);
      if (speech.playbackRate !== 1.4) throw new Error('Delivery speed did not update');
      femaleLab.reset();
      await until(() => speech.paused && !femaleLab.performanceLayer.active);
      return 'Reply start, pause, speed change, resume and reset passed';
    })()`));
    return;
  }
  if (process.argv.includes('--bench')) {
    if (process.argv.includes('--fixed')) await evaluate("document.getElementById('adaptive').checked = false; document.getElementById('adaptive').onchange(); true");
    console.log(await evaluate(`(async () => {
      const audio = document.getElementById('speech');
      const start = performance.now();
      await audio.play();
      const started = performance.now();
      const times = [];
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        times.push(performance.now());
      } while (times.at(-1) - started < 5000);
      const result = { playMs: started-start, frames: times.length, fps: (times.length-1)*1000/(times.at(-1)-times[0]),
        audioTime: audio.currentTime, calls: femaleLab.renderer.info.render.calls, width: femaleLab.renderer.domElement.width,
        rate: audio.playbackRate, shaderErrors: femaleLab.renderer.info.programs.filter(program => program.diagnostics?.runnable === false).length };
      audio.pause();
      return result;
    })()`));
    return;
  }
  await evaluate("document.getElementById('adaptive').checked = false; document.getElementById('adaptive').onchange(); true");
  if (process.argv.includes('--lighting-review')) {
    const folder = path.join(__dirname, 'output/female-lab/upper-lip-lighting');
    fs.mkdirSync(folder, { recursive: true });
    await evaluate(`(async () => {
      window.reviewThree = await import('./vendor/three.module.js');
      femaleLab.renderer.setAnimationLoop(null); femaleLab.reset();
      femaleLab.performance.setSpeechPose({jaw:.65,seal:0,pucker:0,stretch:.1});
      for(let step=0;step<20;step++) femaleLab.performance.update(.05,1);
      femaleLab.camera.position.set(.015,1.51,.38); femaleLab.controls.target.set(0,1.50,0); femaleLab.controls.update();
      window.reviewMaterials = [];
      femaleLab.model.traverse(mesh => { if(mesh.isMesh) reviewMaterials.push([mesh,mesh.material]); });
      return true;
    })()`);
    for (const mode of ['original', 'unlit', 'no-shadows', 'level-fill', 'skin-diffuse']) {
      const png = await evaluate(`(() => {
        for (const [mesh, material] of reviewMaterials) mesh.material = material;
        femaleLab.skinLighting.setStrength('${mode}' === 'skin-diffuse' ? .55 : 0);
        const fill = femaleLab.scene.getObjectByName('studio-fill');
        fill.position.set(3,2.8,2); fill.target.position.set(0,1,0);
        femaleLab.renderer.shadowMap.enabled = '${mode}' !== 'no-shadows';
        if ('${mode}' === 'level-fill') { fill.position.set(3,1.4,3.5); fill.target.position.set(0,1.5,0); }
        if ('${mode}' === 'unlit') for (const [mesh, material] of reviewMaterials) {
          const convert = source => new reviewThree.MeshBasicMaterial({map:source.map,color:source.color,vertexColors:source.vertexColors,alphaTest:source.alphaTest,side:source.side});
          mesh.material = Array.isArray(material) ? material.map(convert) : convert(material);
        }
        femaleLab.scene.updateMatrixWorld(true);
        femaleLab.renderer.render(femaleLab.scene,femaleLab.camera);
        if (femaleLab.renderer.info.programs.some(program => program.diagnostics?.runnable === false)) throw new Error('Lighting shader failed to compile');
        return femaleLab.renderer.domElement.toDataURL('image/png');
      })()`);
      fs.writeFileSync(path.join(folder, mode + '.png'), Buffer.from(png.split(',')[1], 'base64'));
    }
    console.log(folder);
    return;
  }
  if (process.argv.includes('--lip-review')) {
    const folder = path.join(__dirname, 'output/female-lab/upper-lip-review');
    fs.mkdirSync(folder, { recursive: true });
    await evaluate(`(async () => {
      femaleLab.renderer.setAnimationLoop(null);
      femaleLab.reset();
      femaleLab.skinLighting.setStrength(0);
      const { GLTFLoader } = await import('./vendor/GLTFLoader.js');
      const { createFemalePerformance } = await import('./female-performance.js');
      window.lipBaseline = (await new GLTFLoader().loadAsync('../output/upper-lip-baseline/female-lab.glb')).scene;
      lipBaseline.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } });
      femaleLab.model.parent.add(lipBaseline);
      window.lipBaselineFace = createFemalePerformance(lipBaseline);
      femaleLab.camera.position.set(.015, 1.51, .38);
      femaleLab.controls.target.set(0, 1.50, 0);
      femaleLab.controls.update();
      return true;
    })()`);
    const poses = {
      rest: { jaw: 0, seal: 0, pucker: 0, stretch: 0 },
      closed: { jaw: .4, seal: 1, pucker: 0, stretch: 0 },
      vowel: { jaw: .65, seal: 0, pucker: 0, stretch: .1 },
      rounded: { jaw: .35, seal: 0, pucker: .85, stretch: 0 },
      labiodental: { jaw: .08, seal: .3, pucker: 0, stretch: .15, lowerLipRoll: 1 },
      friendly: { jaw: .45, seal: 0, pucker: 0, stretch: .1 },
    };
    const images = [];
    for (const [name, pose] of Object.entries(poses)) for (const baseline of [true, false]) {
      const png = await evaluate(`(() => {
        femaleLab.reset(); lipBaselineFace.reset();
        femaleLab.model.visible = ${!baseline}; lipBaseline.visible = ${baseline};
        const face = ${baseline} ? lipBaselineFace : femaleLab.performance;
        if ('${name}' === 'friendly') face.setExpression('Friendly');
        face.setSpeechPose(${JSON.stringify(pose)});
        for (let step = 0; step < 20; step++) face.update(.05, 1);
        femaleLab.scene.updateMatrixWorld(true);
        femaleLab.renderer.render(femaleLab.scene, femaleLab.camera);
        return femaleLab.renderer.domElement.toDataURL('image/png');
      })()`);
      const file = `${name}-${baseline ? 'before' : 'after'}.png`;
      fs.writeFileSync(path.join(folder, file), Buffer.from(png.split(',')[1], 'base64'));
      images.push({ file, name, baseline, pose });
    }
    const modelHashes = Object.fromEntries(['female-lab', 'upper-lip-baseline'].map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, 'output', name, 'female-lab.glb'))).digest('hex')]));
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ modelHashes, images, method: 'Identical controller, lighting, camera and poses; only upper-lip geometry changes' }, null, 2));
    fs.writeFileSync(path.join(folder, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Upper lip comparison</title><style>body{background:#17202a;color:white;font:16px system-ui}main{display:grid;grid-template-columns:1fr 1fr}img{width:100%}figure{margin:8px}</style><h1>Upper lip: before / after</h1><p>Same speech controls and lighting. Fixed poses, not anatomical approval.</p><main>${images.map(item => `<figure><img src="${item.file}"><figcaption>${item.name} / ${item.baseline ? 'before' : 'after'}</figcaption></figure>`).join('')}</main>`);
    console.log(folder);
    return;
  }
  if (process.argv.includes('--review')) {
    const folder = path.join(__dirname, 'output', variant ? 'identity-variant' : 'female-lab', process.argv.includes('--fitted') ? 'fitted-review' : 'performance-review');
    fs.mkdirSync(folder, { recursive: true });
    await evaluate(`(async () => {
      window.reviewTrack = await import('./character-performance-track.js');
      window.reviewSpeech = await import('./female-articulation-speech.js');
      window.reviewSample = await (await fetch('../output/speech-sample.json')).json();
      window.reviewCues = reviewSpeech.prepareCues(reviewSample.cues);
      femaleLab.renderer.setAnimationLoop(null);
      return true;
    })()`);
    const frames = [];
    const reviewTimes = await evaluate('[0, ...femaleLab.conversation.segments.filter(segment => segment.end-segment.start>=.9).map(segment => Number((segment.start+(segment.end-segment.start)*.42+.12).toFixed(3))), femaleLab.performanceTrack.blinks.find(frame => frame.value===1).time, 5, 9]');
    for (const time of reviewTimes) for (const layered of [false, true]) {
      const result = await evaluate(`(() => {
        femaleLab.reset();
        const sample = reviewTrack.samplePerformanceTrack(femaleLab.performanceTrack, ${time});
        for (let step = 0; step < 20; step++) {
          femaleLab.performanceLayer.beforeFrame();
          if (${layered}) femaleLab.performanceLayer.setFace(sample);
          femaleLab.performance.setSpeechPose(reviewSpeech.sampleArticulationSpeech(reviewCues, ${time}));
          femaleLab.performance.update(.05, ${time});
          if (${layered}) femaleLab.performanceLayer.setBones(sample, ${time});
        }
        femaleLab.model.updateMatrixWorld(true);
        femaleLab.renderer.render(femaleLab.scene, femaleLab.camera);
        const state = femaleLab.performance.state;
        if (!Object.values(state.shapes).every(Number.isFinite)) throw new Error('Non-finite face state');
        return { png: femaleLab.renderer.domElement.toDataURL('image/png'), state, sample };
      })()`);
      const name = `${time}-${layered ? 'coordinated' : 'mouth-only'}.png`;
      fs.writeFileSync(path.join(folder, name), Buffer.from(result.png.split(',')[1], 'base64'));
      frames.push({ name, time, layered, state: result.state, sample: result.sample });
    }
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ identity: variant ? 'variant' : 'default', method: 'Fixed-time pose comparisons, not real-time benchmark or visual approval', frames }, null, 2));
    fs.writeFileSync(path.join(folder, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Shared performance comparison</title><style>body{background:#17202a;color:white;font:16px system-ui}main{display:grid;grid-template-columns:1fr 1fr}img{width:100%}figure{margin:8px}</style><h1>${variant ? 'Variant' : 'Original'}: mouth-only / coordinated</h1><p>Authored performance; same procedural mouth shapes. Not a realism approval.</p><main>${frames.map(frame => `<figure><img src="${frame.name}"><figcaption>${frame.time}s / ${frame.layered ? 'coordinated' : 'mouth-only'}</figcaption></figure>`).join('')}</main>`);
    console.log(folder);
    return;
  }
  if (process.argv.includes('--frames')) {
    const identityFolder = path.join(__dirname, 'output', variant ? 'identity-variant' : 'female-lab');
    const brisk = process.argv.includes('--brisk');
    const rate = brisk ? 1.2 : 1;
    const fitted = process.argv.includes('--fitted');
    const folder = path.join(identityFolder, fitted ? 'fitted-frames' : brisk ? 'home-frames' : 'coordinated-frames');
    fs.mkdirSync(folder, { recursive: true });
    const duration = await evaluate(`(async () => {
      window.progressSampler = await import('./female-articulation-speech.js');
      window.progressPerformance = await import('./character-performance-track.js');
      window.progressSample = await (await fetch('../output/speech-sample.json')).json();
      window.progressCues = progressSampler.prepareCues(progressSample.cues);
      femaleLab.renderer.setAnimationLoop(null);
      return progressSample.duration_seconds;
    })()`);
    const fps = brisk ? 30 : 24;
    const count = Math.ceil(duration * fps / rate);
    for (let frame = 0; frame < count; frame++) {
      const time = frame * rate / fps;
      const encoded = await evaluate(`(() => {
        femaleLab.performanceLayer.beforeFrame();
        const layered = document.getElementById('full-performance').checked;
        const sample = window.progressPerformance.samplePerformanceTrack(femaleLab.performanceTrack, ${time});
        if (layered) femaleLab.performanceLayer.setFace(sample);
        femaleLab.performance.setSpeechPose(progressSampler.sampleArticulationSpeech(progressCues, ${time}));
        femaleLab.performance.update(${1 / fps}, ${time});
        if (layered) femaleLab.performanceLayer.setBones(sample, ${time});
        femaleLab.model.updateMatrixWorld(true);
        femaleLab.renderer.render(femaleLab.scene, femaleLab.camera);
        return femaleLab.renderer.domElement.toDataURL('image/png');
      })()`);
      fs.writeFileSync(path.join(folder, `${String(frame).padStart(5, '0')}.png`), Buffer.from(encoded.split(',')[1], 'base64'));
      if (frame % 48 === 0) console.log(`Rendered ${frame}/${count} frames`);
    }
    const ffmpeg = path.join(__dirname, 'tools/video-review-deps/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe');
    const target = path.join(identityFolder, fitted ? 'fitted.mp4' : brisk ? 'home.mp4' : 'coordinated-speaking-offline.mp4');
    const result = spawnSync(ffmpeg, ['-hide_banner', '-y', '-framerate', String(fps), '-i', path.join(folder, '%05d.png'),
      '-i', path.join(__dirname, 'output/speech-sample.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-crf', '18',
      '-pix_fmt', 'yuv420p', '-af', 'atempo=' + rate, '-c:a', 'aac', '-t', String(duration / rate), '-movflags', '+faststart', target], { windowsHide: true, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr || 'Video encoding failed');
    const sources = ['preview/character-performance-layer.js', 'preview/character-performance-track.js', 'preview/conversational-performance.js', 'preview/skin-lighting.js', 'preview/female-stage.js', 'preview/female-lab.js', 'preview/female-performance.js', 'preview/female-articulation-speech.js', 'preview/articulation-speech.js', 'preview/facial-coupling.js', 'output/speech-sample.json', 'output/speech-sample.wav', `output/${variant ? 'identity-variant' : 'female-lab'}/female-lab.glb`];
    sources.push('preview/hair.js', 'preview/home-portrait.js', 'preview/portrait-face.js', 'preview/living-room.png', 'preview/reply-motion.js');
    if (fitted) sources.push('preview/face-fit.js', 'preview/fit-mesh.js', 'preview/face-calibration.js', 'preview/portrait-atlas.js', 'preview/skin-atlas.js', 'preview/fit-reference.png');
    const hashes = Object.fromEntries(sources.map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, name))).digest('hex')]));
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ fps, count, duration: duration / rate, rate, source_sha256: hashes, method: 'Offline fixed-time screenshots with authored performance' }, null, 2));
    console.log(target);
    return;
  }
  const recording = await evaluate(`(async () => {
    const canvas = document.querySelector('canvas');
    const speech = document.getElementById('speech');
    speech.onplay = null;
    const context = new AudioContext();
    await context.resume();
    const source = context.createMediaElementSource(speech);
    const destination = context.createMediaStreamDestination();
    source.connect(destination);
    const stream = canvas.captureStream(24);
    destination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('WebM recording unavailable');
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2500000 });
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const finished = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject; });
    const ended = new Promise(resolve => speech.addEventListener('ended', resolve, { once: true }));
    speech.currentTime = 0;
    recorder.start();
    await speech.play();
    await ended;
    await new Promise(resolve => setTimeout(resolve, 400));
    recorder.stop();
    await finished;
    const blob = new Blob(chunks, { type: mimeType });
    const encoded = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); });
    stream.getTracks().forEach(track => track.stop());
    await context.close();
    return { encoded, duration: speech.duration, width: canvas.width, height: canvas.height, mimeType };
  })()`);
  const target = path.join(__dirname, 'output/female-lab/progress-speaking.webm');
  const marker = ';base64,';
  const markerIndex = recording.encoded.indexOf(marker);
  if (markerIndex < 0) throw new Error('Recording is not base64 encoded');
  const video = Buffer.from(recording.encoded.slice(markerIndex + marker.length), 'base64');
  if (video.length < 10000 || video.readUInt32BE(0) !== 0x1a45dfa3) throw new Error('Invalid or empty WebM recording');
  fs.writeFileSync(target, video);
  delete recording.encoded;
  console.log(JSON.stringify({ file: target, bytes: fs.statSync(target).size, ...recording }));
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  if (socket) socket.close();
  if (browser) browser.kill();
  server.kill();
});
