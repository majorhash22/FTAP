# Aegis viewer

Choose **Trophy** in the tournament navigation or open the [Aegis page](aegis/) directly. The Aegis fills the window in its own page. Old `aegis.html` and `index.html#trophy` links redirect here. Use the top-left arrow to return to the homepage.

Where the browser supports fullscreen, the top-right button enters or exits it. The controls fade after three seconds of inactivity in fullscreen and reappear on mouse movement, touch or keyboard input. They stay visible during keyboard focus. Exiting fullscreen preserves the current view.

- Drag to rotate and use the wheel, pinch gesture or plus and minus buttons to zoom.
- Choose **Engraving** to see the back. **Front** and **Engraving** both recenter the model.
- Select **Move** to pan by dragging. Shift-drag and two-finger movement also pan.
- With the model focused, the arrow keys rotate or pan. Use plus and minus to zoom. **Home**, **0** and **Reset** restore the original angle, position, zoom and rotation mode.

The Aegis follows the supplied three-view reference with detailed silver relief panels, a bronze filigree frame, woven dark backing, and a polished back plate. The two transparent surface images were created with the built-in image generation tool; their prompts are saved in [assets/aegis-art-prompts.md](assets/aegis-art-prompts.md).

The physical body follows the front image's traced alpha outline, including its concave side cut-outs and narrow lower base. A thin bronze edge, raised central boss and stud caps, and fine surface displacement provide depth. Cooler lighting and small bevels retain the aged metal appearance. The champion names are added to the back plate's color and bump maps to look engraved. This remains a reference-inspired, texture-mapped 3D model.

## Engraving

The viewer reads the year, team and five comma-separated player names from `#trophy-year`, `#trophy-team` and `#trophy-players` in [aegis/index.html](aegis/index.html). Keep these fields and the page title in sync with the champions slide in [tournament/index.html](tournament/index.html). The integration tests compare the engraving fields with that slide.

The current engraving reads **2025 / Smoke Spammers / Bryan / Jayries / Jhim / Lloyd / Den**. These occupy seven stacked serif rows in one panel at the top of the silver ring, framed by two fine radial dividers with forked ends. Light and dark cuts in the color map and a matching bump map give the text an etched finish. The remaining ring stays blank for future winning teams.

## Files and loading

- [trophy.js](trophy.js): model, textures, lighting, pointer and keyboard controls, loading and fallback.
- [trophy.css](trophy.css): full-window layout and fullscreen controls.
- [assets/aegis-front-detailed.png](assets/aegis-front-detailed.png) and [assets/aegis-back-detailed.png](assets/aegis-back-detailed.png): transparent front and back artwork.
- [assets/aegis-shape.js](assets/aegis-shape.js): alpha-traced silhouette and texture alignment.
- [tools/build-aegis-art.cjs](tools/build-aegis-art.cjs): rebuilds geometry metadata after changing the source artwork. Run the image optimizer afterward to refresh the hosted and embedded WebP copies.
- [tools/optimize-images.cjs](tools/optimize-images.cjs): builds the optimized images, lightweight trophy preview, and lossless direct-file textures. Requires the development-only `sharp` package.
- [assets/vendor/](assets/vendor/): the local Three.js 0.187.0 bundle, license, and source notes.
- [tests/trophy.test.cjs](tests/trophy.test.cjs): integration checks requiring only Node.

The homepage does not load the Aegis artwork or renderer. The viewer immediately loads its local Three.js bundle, shape data and two lossless WebP textures. Direct `file://` opening uses the identical WebP data embedded in `assets/aegis-local-textures.js` to avoid file-origin restrictions. HTTP pages skip this larger script. The viewer renders on demand and honors reduced-motion settings for view changes.

A two-sided CSS image stays interactive while the WebGL model loads or if WebGL is unavailable. It supports rotation, pan, zoom, reset and the same engraving, with less depth than the sculpted model. Turns made during loading carry over to the WebGL model. With JavaScript disabled the front image, champion information and link home remain available.

## Verification

Run the viewer tests with Node.js 24 or later.

~~~powershell
node --test tests/trophy.test.cjs
~~~

The tests use real Three.js geometry with a simulated DOM and renderer. They cover page links, engraving consistency, fullscreen controls and rejection handling, camera fit, geometry, image integrity, pointer gestures, keyboard controls and the image fallback.

For a browser check, follow **Trophy** from the tournament and check-in pages, inspect both sides, zoom, enter and exit fullscreen and follow the arrow home. Check portrait and landscape orientation, the legacy bookmark, direct file opening and the image fallback with WebGL disabled.
