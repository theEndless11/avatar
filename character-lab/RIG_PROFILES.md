# Reusing character performances

Open [Performance library](http://127.0.0.1:8874/preview/acting-review.html) on the current review server. Expand **Try another character built on either template**. Select the optional mapping first, then a self-contained GLB. The selected mapping is kept in the page while you try additional characters. Clear it before switching families.

## Trying a static character

Open [Automatic rig](http://127.0.0.1:8874/preview/auto-rig.html). The default example is the imported Hy3D bust. Select an embedded, uncompressed triangle GLB with no existing joints, animations or morphs. Use Y up and +Z forward. Keep the arms separated and angled down for full bodies. The preview accepts up to 500,000 vertices.

1. Check the selected body type and toggle **Show skeleton**. Full bodies get 19 joints and busts get five. Limb positions come from approximate anatomical heights and mesh cross-sections.
2. Choose **Face**. If the eye or lip movement misses the feature, adjust the landmarks and rebuild from the original file. A failed detection falls back to estimated anchors.
3. Compare Playful and Angry, then play the sample. For a custom recording select its optional timing JSON before the audio. Without timing the mouth uses audio energy and brightness. Full-body arms follow detected accents.
4. Download the GLB and reopen it here to reuse the skeleton and 13 base shapes. Keep the original to change the fit. Runtime expression corrections, voice and physics stay in the player.

The automatic binding preserves existing surfaces. Fused eyelids, teeth, lips and hair still move with nearby skin. For close-up speech, use a template with separate mouth surfaces. The ponytail solver requires an authored strand layout and a head attachment. It simulates 36 locks and a core with approximate contact surfaces. Short hair and buns stay attached to the head.

## Conversation controls

In [conversation mode](http://127.0.0.1:8874/preview/female-lab.html?chat), play a reply or import a voice clip. Use **Body responsiveness** to change the added torso, shoulder and arm movement. Zero keeps the original acting and audio gestures. **Camera eye contact and glances** adds camera tracking and brief shifts of attention. Choosing a deliberate action temporarily takes priority over camera tracking.

Each character needs a neutral forward pose. The face adapter estimates mouth and eye positions from smile and blink shapes. Seven speech corrections adjust lip volume, cheek volume, chin follow-through, compression, jaw pull, corner stretch and cheek gathering. The body adapter resolves available joints in character space. Eyes need two independently movable eye bones or eye pivots. A fused bust can use facial corrections but cannot turn its eyeballs independently. Test a new rig with rounded vowels, a broad smile, lip closures and a head turn.

In **Face close-up**, play a reply and compare **Speech skin movement** at zero and full strength. Zero removes only the extra tissue motion. To measure the added motion across the three bundled rigs, run `node tools/measure-speech-skin.mjs` from `character-lab`. It reports the highest frame average per region during the timed sample, excluding jaw bone and head motion. These measurements describe this model and sample. They are not motion capture benchmarks.

## Reply gesture library

In conversation mode expand **Reply gestures**. Pick a motion and press **Play gesture** to inspect it alone. **Save timed labels** downloads the plan for the current audio. Times use the recording clock in seconds, even if playback speed changes. Default playback picks widely separated accents and cycles through a small conversational subset. It has no transcript or trained intent predictor. Entries marked `audio` are timing guesses.

For a recording lasting at least 6 seconds, this optional timing JSON cues two gestures. Select the JSON before choosing the audio. Add `cues` to the same object if timed visemes are available. An empty gestures array keeps the hands at rest during the reply.

```json
{
  "gestures": [
    {"id":"first-option","start":0.3,"text":"We could take the train","gain":0.8},
    {"id":"second-option","start":3.2,"text":"Or we could walk","gain":0.75}
  ]
}
```

Use sorted non-overlapping clips within the audio duration. Start marks the beginning of preparation. Gain runs from 0 to 1. When reviewing auto-generated entries, change the source to `supplied` only after checking the gesture against the actual words. Retain the audio and transcript separately. Example phrases in the catalog are suggestions, not observed training pairs.

Run `node tools/export-gestures.mjs` after changing the library. It writes two files under `output`.

- `gesture-library.json` contains authored keys for both arms, action labels, durations and interpolation rules.
- `gesture-sequences.jsonl` contains one labeled sequence per line at 30 samples per second, plus the exact final rest pose. Each row gives time, then five channels per arm in the listed order. Lift is normalized. The remaining channels use radians. Left and right refer to the character.

The player resolves arm and wrist joints through the joint profile. Finger relaxation uses the measured palm plane when the finger chains are available. The automatic 19-joint binding supports the arm and wrist paths only. The shared portrait pass uses compatible female eye, skin and dental meshes. It preserves existing photo fits. Check new characters for hand clearance and eyelid closure before reusing the controls.

## Authoring a new character

Start with a copy of a rigged template. Keep its skeleton hierarchy, joint orientations, rest pose, skin weights, morph semantics, material regions and diagnostic clips. Sculpt the identity in the neutral pose and transfer the corresponding changes to each facial shape. Inspect the eyelids, inner lips, mouth seal, teeth, shoulders and scalp at full motion. The controls assume Y up, Z forward, metre units and a common local coordinate system for facial primitives.

| Family | Current examples | Required features |
| --- | --- | --- |
| Female lab | Aster and the identity variant | Separate left and right eyelid shapes, brows, jaw and eyes, tongue, skinned hair cap, skin and suit regions |
| Combined lab | Older male rig | Staged blink and lip shapes, separate fitted eyes, short hair, training garments, body clips |

The importer identifies the family by rig features. A character's gender does not determine its joint axes, mesh order or skinning. For a new model with a different skeleton, first retarget to a supported template or write a new adapter. A name mapping alone cannot bind an unrigged sculpt.

## Naming

The [example mapping](preview/example-bindings.json) maps source names on the left to template names on the right. Include only the names that differ. The four supported groups are `nodes` (including joints), `materials`, `targets` (morph names) and `clips`. You can also store the object in `asset.extras.rigBindings` when exporting a GLB. A selected file takes precedence. Mappings are applied to a copy in browser memory. Unknown names and conflicting destinations produce errors.

## What happens at load time

- `preview/rig-profile.js` reads the GLB manifest and checks skeleton, face, material and clip requirements. These checks cannot evaluate deformation quality.
- `preview/joint-profile.js` resolves head, chest, clavicle, arm and wrist roles. For custom runtime use, set `model.userData.jointMap` before binding. This overrides only the role resolver. Use the importer mapping for other consumers of the template names.
- `preview/facial-profile.js` measures eyelid and smile displacement centers, then derives shape offsets and surface normals in face-relative coordinates. The preset weights and skin creases are shared. Lip press and chin raise release during speech, and mouth-corner motion reduces around closures. Extremely large lip-seal deltas trigger a preview correction. This is an approximation and should be checked against the source mesh.
- `preview/acting-library.js` combines the pose with upper-body posture and one-shot gestures. Captured body playback keeps priority in the female viewer.
- Female hair uses the source scalp, brow plane and joint rest transforms. The tie and crown follow the head. The tail blends toward the upper torso. Male short styles reshape an existing short hair mesh. Clothing options depend on existing garment regions.

These controls run in the browser. They do not modify the source GLB or simulate individual muscles, hair fibers or cloth collisions.

## Verification

Run `node check_facial_profile.mjs`, `node check_joint_profile.mjs` and `node check_hair_binding.mjs` from character-lab. Run `node check_female_lab.cjs --browser --library` to check importing the renamed variant and the original combined character. Use `--browser --chat --acting --faces-only` for fresh expression renders and append `--variant` for the second identity.
