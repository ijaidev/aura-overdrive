# Optional subject + plate pass

For one continuous live-action shot, create a silent CRF 12 intermediate. Run setup once in a dedicated job directory beside the shot JSON.

```sh
npm install --prefix . --no-save --ignore-scripts --no-audit --no-fund onnxruntime-node@1.20.1
curl -fL https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx -o rvm.onnx
node <skill>/scripts/composite.cjs shot.json
```

Use `npm.cmd` and `curl.exe` in Windows PowerShell. The script checks the model digest. To reuse an existing install set `model` to the weights beside `node_modules`. Resolve all paths from the JSON directory.

```json
{
  "src":"turn.mp4", "start":1.2, "duration":0.8,
  "plate":"storm.jpg", "out":"turn-storm.mp4",
  "size":[1080,1920], "fps":30, "zoom":1.08, "focus":[0.52,0.48],
  "tint":"81ff35", "rim":0.42,
  "eyes":[[0,0.46,0.31,0.54,0.31,0],[0.12,0.47,0.30,0.55,0.30,1.5],[0.8,0.49,0.32,0.57,0.32,0.9]]
}
```

- `zoom` = foreground height / canvas height. `focus` places a normalized source point at canvas center within crop bounds. Smaller subjects bottom-align. Plates center-cover and hold the last frame.
- `eyes` is optional. Each row is `[clipSecond,leftX,leftY,rightX,rightY,gain]`, measured on the uncropped display frame in [0,1]. Interpolate between keys. Key zero gain during occlusions.
- Check motion edges, props and face alignment. RVM extracts all people. Optional `keep:[x0,y0,x1,y1]` clips the matte to a normalized source box. Increase `detail` from 480 to 720 for thin contours.
