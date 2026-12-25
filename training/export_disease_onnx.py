"""
Export Disease Classifier to ONNX and verify PyTorch vs ONNX Runtime parity (Milestone 11).
Outputs:
  - models/disease_classifier.onnx
  - models/disease_classes.json
  - models/disease_labels.json (compatible with OnnxCropDiseaseRunner)
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

if sys.platform == "win32":
    _scripts_dir = os.path.join(sys.prefix, "Scripts")
    if os.path.isdir(_scripts_dir):
        os.add_dll_directory(_scripts_dir)

import numpy as np


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Disease Classifier to ONNX and verify parity.")
    parser.add_argument("--ckpt", default="models/best_disease_mobilenetv3.pt")
    parser.add_argument("--out-dir", default="models")
    args = parser.parse_args()

    import torch
    import torch.nn as nn
    from torchvision import models

    if sys.platform == "win32":
        scripts_dir = os.path.join(sys.prefix, "Scripts")
        if os.path.isdir(scripts_dir):
            os.add_dll_directory(scripts_dir)
    import onnxruntime as ort

    ckpt = torch.load(args.ckpt, map_location="cpu", weights_only=False)
    classes = ckpt["classes"]

    model = models.mobilenet_v3_small(weights=None)
    model.classifier[3] = nn.Linear(model.classifier[3].in_features, len(classes))
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = out_dir / "disease_classifier.onnx"

    dummy = torch.randn(1, 3, 224, 224)
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )

    with torch.no_grad():
        pt_out = model(dummy).numpy()

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    t0 = time.perf_counter()
    ort_out = sess.run(None, {"input": dummy.numpy()})[0]
    first_ms = (time.perf_counter() - t0) * 1000
    max_diff = float(np.max(np.abs(pt_out - ort_out)))

    meta = {
        "model_name": "mobilenet_v3_small",
        "model_version": "1.0.0-m11",
        "input_shape": [1, 3, 224, 224],
        "normalization": {"mean": [0.485, 0.456, 0.406], "std": [0.229, 0.224, 0.225]},
        "classes": classes,
        "onnx_file_bytes": onnx_path.stat().st_size,
        "max_abs_diff_vs_pytorch": round(max_diff, 8),
        "first_inference_ms": round(first_ms, 2),
    }
    for fname in ("disease_classes.json", "disease_labels.json"):
        with open(out_dir / fname, "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=2)

    print(f"Exported {onnx_path} ({onnx_path.stat().st_size / 1e6:.2f} MB) | max_diff={max_diff:.2e} | first_ms={first_ms:.2f}")


if __name__ == "__main__":
    main()
