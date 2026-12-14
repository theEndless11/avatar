# Apartment preview

Run `node serve.cjs` in character-lab and open the port printed by the server. The two routes are `/preview/female-lab.html?chat&world` and `/preview/body-lab.html?combined=1&world`. Use **Switch** to load the other character. Each page has its own scene and state.

## Controls

Use **Location** in Explore to change environments. Both viewer URLs accept `&location=harbor` (Meridian Quay), `&location=summit` (Larch Lake), `&location=orbit` (Kepler Station) or `&location=home`. The scenery uses three local PNG panoramas mirrored around the horizon. The moving ferry, sailboat and satellite, deck, seating and railings are 3D objects. Movement stays on the deck. Lighting changes tint the scene while the underlying artwork keeps its original time of day.

**Explore deck** walks across the deck, describes the location and returns to the bench for another observation. Try `walk to the lookout and wave` or `sit on the bench, then describe the view`. **Describe view** and **Tell me more** play local speech with matching captions and face cues. Each character has 27 scripted replies. The gesture player uses pauses in the recorded viseme timeline to separate phrases. Run `generate_room_lines.ps1` on Windows with the Zira and David desktop voices to rebuild the banks.

Choose **Portrait** or append `&portrait` for a face close-up. **Full resolution** reloads the viewer with antialiasing and dynamic deck shadows and disables automatic downscaling. Leave it off for speed. The combined character defaults to Mayfair navy in Explore. Use **Wardrobe** to switch suits and casual looks. The garments use the existing fitted mesh and shader detailing, with separate bone-bound shoes.

Run `node check_female_lab.cjs --browser --locations` to capture both characters and check WebGL programs on all locations.

- Open [Sofa conversation](http://127.0.0.1:8874/preview/female-lab.html?chat&world&seated) to start at the cushion. On either apartment page select a **Sofa** posture to walk over and sit. **Stand** rises in place. A walking command gets up and moves away.
- **Sit and talk** plays three short local replies with posture changes. **Speak** plays the loaded recording. Try `sit listening, say hello, cross left, describe the room, then stand up`. Change the posture during playback to move without restarting the audio. Changing commands replaces the remaining queue.
- The main female viewer offers **Trousers & boots** and **Reply gestures** below the apartment controls. The legwear fits the main rig. The viewer adds it at runtime. The 36 gesture paths share seated arm controls, and local replies rotate through smaller groups matched to the line. Select **Conversation** for a closer view.
- Use `node check_world_sit.mjs` for both skeletons and `node check_female_lab.cjs --browser --sitting` for the seated female browser sequence. The cushion, palm and foot targets are approximate. There is no soft cushion deformation or collision solver for thighs, hands or cloth.

- Hold W, A, S or D to walk. W moves toward the window. Click a floor location to move there. Drag to orbit and scroll to zoom.
- Choose Follow, Room or Conversation to reframe. Lighting offers Day, Sunset and Night.
- Use the command box for a destination such as `walk left`, `come closer`, `go to the window` or `center`. Commands use the room axes. Characters turn toward the camera after arriving.
- Try `wave`, `nod`, `bow`, `shrug`, `present`, `welcome` or `shake head` while moving. Use `speak` to play the current recording and `stop` to stop walking and audio. The main female viewer also accepts local audio and optional timing JSON.
- For a mouth inspection return to the regular conversation page, select Face close-up or Mouth, then play a reply.

## Runtime

The active page exposes `window.femaleLab.world` or `window.bodyLab.world`. An external dialogue controller can call `world.command("wave")`, `world.place(x,z)` in metres and read `world.moving` or `world.busy`. The local dialogue uses a fixed phrase list. There is no microphone listener or live LLM service in this room.

### Spoken replies and sequences

Use **Say hello** or **Walk and explain** to try the scripted room dialogue. The **Speak** button still plays the original or uploaded sample. Room replies have their own audio channel and appear as captions. Both voices and mouth timings are stored locally. Regenerate them on Windows with `generate_room_lines.ps1` using Zira and David Desktop.

The command box accepts up to eight steps joined with commas, “and” or “then”. A new request replaces queued steps. Stop cancels movement, gestures, speech and remaining steps. Questions resolve when their step starts. Try these examples.

- Walk to the window, turn back and say hello
- Walk to the sofa, nod, then where are you?
- Make it sunset, then what's it like outside?
- What can you do?
- Come closer and wave
- Describe the room

Run `node check_room_dialogue.mjs` to check the phrase parser and all 30 audio files. The browser world check also exercises scripted speech and the jaw controls on both rigs.

The navigable area is a rectangle inset from the apartment furniture. The walk layer solves for ankle targets on a flat floor. Turning is a root rotation. There is no obstacle search, stair support or turn-in-place foot locking. New rigs need compatible leg chains and a neutral forward stance. The tests in `check_world_walk.mjs` exercise forward travel and interruptions on both exported skeletons.

The female conversation viewer samples adjacent articulation poses using the audio clock. Full closures and F/V contacts pass through. Lip support and dental shading are viewer corrections applied on top of the base rig. The original GLB and Blender audits cover the underlying rig. Check the rendered mouth separately with `node check_female_lab.cjs --browser --mouth-only`. The apartment browser check uses `node check_female_lab.cjs --browser --world`.
