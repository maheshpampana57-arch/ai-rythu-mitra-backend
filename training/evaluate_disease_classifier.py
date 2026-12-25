"""
Disease Classifier Evaluation Script (Milestone 11).
Evaluates `models/best_disease_mobilenetv3.pt` on the held-out test split in `training/splits_disease.json`.
Generates per-class Precision/Recall/F1, Macro F1, Confusion Matrix JSON & PNG.
"""

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np

if sys.platform == "win32":
    _scripts_dir = os.path.join(sys.prefix, "Scripts")
    if os.path.isdir(_scripts_dir):
        os.add_dll_directory(_scripts_dir)


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate Disease Classifier on held-out test split.")
    parser.add_argument("--splits", default="training/splits_disease.json")
    parser.add_argument("--ckpt", default="models/best_disease_mobilenetv3.pt")
    parser.add_argument("--report-dir", default="training/reports")
    args = parser.parse_args()

    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import torch
    import torch.nn as nn
    from PIL import Image
    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
    from torch.utils.data import DataLoader, Dataset
    from torchvision import models, transforms

    with open(args.splits, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(args.ckpt, map_location=device, weights_only=False)
    classes = ckpt["classes"]
    cls_to_idx = {c: i for i, c in enumerate(classes)}

    model = models.mobilenet_v3_small(weights=None)
    model.classifier[3] = nn.Linear(model.classifier[3].in_features, len(classes))
    model.load_state_dict(ckpt["state_dict"])
    model.to(device).eval()

    eval_tfm = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    class EvalDS(Dataset):
        def __init__(self, items):
            self.items = [it for it in items if it[1] in cls_to_idx]

        def __len__(self):
            return len(self.items)

        def __getitem__(self, i):
            p, lbl = self.items[i]
            return eval_tfm(Image.open(p).convert("RGB")), cls_to_idx[lbl]

    test_ds = EvalDS(manifest["splits"]["test"])
    test_dl = DataLoader(test_ds, batch_size=32, shuffle=False, num_workers=0)

    y_true, y_pred, confs = [], [], []
    with torch.no_grad():
        for xb, yb in test_dl:
            logits = model(xb.to(device))
            probs = torch.softmax(logits, dim=1).cpu().numpy()
            preds = np.argmax(probs, axis=1)
            y_true.extend(yb.numpy().tolist())
            y_pred.extend(preds.tolist())
            confs.extend(np.max(probs, axis=1).tolist())

    acc = accuracy_score(y_true, y_pred)
    macro_f1 = f1_score(y_true, y_pred, average="macro", zero_division=0)
    cls_rep = classification_report(y_true, y_pred, target_names=classes, output_dict=True, zero_division=0)
    cm = confusion_matrix(y_true, y_pred)

    report_dir = Path(args.report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)

    fig, ax = plt.subplots(figsize=(max(8, len(classes) * 0.55), max(7, len(classes) * 0.5)))
    im = ax.imshow(cm, cmap="Blues")
    ax.set_xticks(range(len(classes)))
    ax.set_yticks(range(len(classes)))
    ax.set_xticklabels(classes, rotation=60, ha="right", fontsize=7)
    ax.set_yticklabels(classes, fontsize=7)
    ax.set_xlabel("Predicted")
    ax.set_ylabel("True")
    ax.set_title(f"Disease Classifier Confusion Matrix (Acc={acc*100:.1f}%, Macro-F1={macro_f1*100:.1f}%)")
    fig.colorbar(im, ax=ax)
    fig.tight_layout()
    cm_png = report_dir / "disease_confusion_matrix.png"
    fig.savefig(cm_png, dpi=150)
    plt.close(fig)

    report = {
        "test_samples": len(y_true),
        "overall_accuracy": round(float(acc), 4),
        "macro_f1": round(float(macro_f1), 4),
        "mean_top1_confidence": round(float(np.mean(confs)) if confs else 0.0, 4),
        "classes": classes,
        "per_class_metrics": {k: v for k, v in cls_rep.items() if k in classes},
        "confusion_matrix": cm.tolist(),
        "confusion_matrix_image": str(cm_png),
    }
    out_json = report_dir / "disease_eval_report.json"
    with open(out_json, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    print(f"Disease Test Accuracy: {acc*100:.2f}% | Macro F1: {macro_f1*100:.2f}% | Samples: {len(y_true)}")
    print(f"Saved report to {out_json} and {cm_png}")


if __name__ == "__main__":
    main()
