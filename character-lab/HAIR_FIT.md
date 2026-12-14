# Fitting the imported bust

From character-lab in PowerShell, run

```powershell
& tools/blender-4.5.9-windows-x64/blender.exe -b --factory-startup --python-exit-code 1 -P color_candidate.py -- --fit-hair
```

Add `--draft` for faster review. Both modes write the GLB, six views and fit.json to
`output/candidate-review/824559fa313d/hair-fit/`. Use the local server to see the detected boundary and matched camera views. The earlier `--refine` output remains in the neighboring contour folder.

## What is fitted

The source is the specific 824559fa313d bust. The portrait and angled image are local files under preview. The angled image is a generated estimate and the frontal image crops the crown.

1. Sample 361 radial strips around the upper face. Train regularized Gaussian color models from local skin and hair samples. Optimize the whole boundary with a continuity penalty.
2. Estimate the direction of hair near each root from local image gradients. Estimate top height using the warm hair boundary in the angled portrait and the calibrated eye and chin positions.
3. Cast onto the mesh, smooth neighboring guides, test the crown against the scalp and build tapered strands. Use the earlier model toward the back of the skull and for the ponytail.
4. Inspect the hairline overlay, both temples, both profiles and the back. A small shift from a search hint is not a likeness score.

## Calibration limits

This is a per-portrait estimator. It keeps no training data between runs. The search anchors, image scale, eye positions, head pose and mesh coordinates are calibrated for this bust. Fit data exposes the source points, initial mesh intersections after smoothing, flow estimates and height in review coordinates. Front hair outside the image and the back are underconstrained. A new character requires new calibration. The exported bust is static.
