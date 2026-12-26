# vt-vrmlib.min.js

Reads .vrm characters (loaded only when somebody uses one): three.js r158's GLTFLoader and @pixiv/three-vrm 2.1.0, both MIT.
`shim.js` points their `three` import at the page's own `window.THREE`, so no second three.js is loaded.

    npm i --legacy-peer-deps --ignore-scripts three@0.158.0 @pixiv/three-vrm@2.1.0 esbuild
    npx esbuild entry.js --bundle --minify --format=iife --alias:three=./shim.js --outfile=vt-vrmlib.min.js

Copy the result to `theme/assets/` (keep the licence line at the top) and raise LIB_V in `theme/assets/vt-own.js`.
