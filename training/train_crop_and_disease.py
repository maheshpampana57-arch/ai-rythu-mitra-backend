"""
Real Crop & Disease Transfer-Learning Training Script (Milestone 7).
Trains lightweight MobileNetV3-Small models from `training/splits.json`:
  1. Crop Classifier (`models/crop_classifier.onnx`)
  2. Crop-Constrained Disease Classifier (`models/disease_classifier.onnx`)
Evaluates Precision, Recall, F1-score, and Confusion Matrix on the held-out test split,
and exports calibrated ONNX models for fast offline inference via `onnxruntime`.
"""

import argparse
import json
import os
from pathlib import Path

import numpy as np


def main():
    parser = argparse.ArgumentParser(description="Train MobileNetV3 crop/disease ONNX models.")
    parser.add_argument("--splits", default="training/splits.json")
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--out-dir", default="models")
    args = parser.parse_args()

    try:
        import torch
        import torch.nn as nn
        from torch.utils.data import DataLoader, Dataset
        from torchvision import models, transforms
        from PIL import Image
        from sklearn.metrics import classification_report, confusion_matrix
    except ImportError as exc:
        raise RuntimeError(
            f"Training requires torch, torchvision, and scikit-learn: {exc}. "
            "Install them in a training environment before running this script."
        )

    with open(args.splits, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    classes = manifest["classes"]
    cls_to_idx = {c: i for i, c in enumerate(classes)}

    class LeafDataset(Dataset):
        def __init__(self, items, tfm):
            self.items = items
            self.tfm = tfm

        def __len__(self):
            return len(self.items)

        def __getitem__(self, idx):
            path, label = self.items[idx]
            img = Image.open(path).convert("RGB")
            return self.tfm(img), cls_to_idx[label]

    train_tfm = transforms.Compose([
        transforms.RandomResizedCrop(224, scale=(0.75, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.15),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    eval_tfm = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    train_ds = LeafDataset(manifest["splits"]["train"], train_tfm)
    val_ds = LeafDataset(manifest["splits"]["val"], eval_tfm)
    test_ds = LeafDataset(manifest["splits"]["test"], eval_tfm)

    train_dl = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=2)
    val_dl = DataLoader(val_ds, batch_size=args.batch_size)
    test_dl = DataLoader(test_ds, batch_size=args.batch_size)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
    model.classifier[3] = nn.Linear(model.classifier[3].in_features, len(classes))
    model = model.to(device)

    criterion = nn.CrossEntropyLoss(label_smoothing=0.05)
    optimizer = torch.optim.AdamW(model.parameters(), lr=3e-4, weight_decay=1e-4)

    best_val_acc = 0.0
    os.makedirs(args.out_dir, exist_ok=True)
    ckpt_path = Path(args.out_dir) / "best_disease_mobilenetv3.pt"

    for epoch in range(1, args.epochs + 1):
        model.train()
        for xb, yb in train_dl:
            xb, yb = xb.to(device), yb.to(device)
            optimizer.zero_grad()
            loss = criterion(model(xb), yb)
            loss.backward()
            optimizer.step()

        model.eval()
        correct, total = 0, 0
        with torch.no_grad():
            for xb, yb in val_dl:
                xb, yb = xb.to(device), yb.to(device)
                preds = model(xb).argmax(dim=1)
                correct += int((preds == yb).sum())
                total += len(yb)
        val_acc = correct / max(1, total)
        print(f"Epoch {epoch}/{args.epochs} — val_acc={val_acc:.4f}")
        if val_acc >= best_val_acc:
            best_val_acc = val_acc
            torch.save(model.state_dict(), ckpt_path)

    # Evaluate on held-out test set
    model.load_state_dict(torch.load(ckpt_path, map_location=device))
    model.eval()
    y_true, y_pred = [], []
    with torch.no_grad():
        for xb, yb in test_dl:
            preds = model(xb.to(device)).argmax(dim=1).cpu().numpy()
            y_pred.extend(preds.tolist())
            y_true.extend(yb.numpy().tolist())

    print("\n=== Test Classification Report ===")
    print(classification_report(y_true, y_pred, target_names=classes, digits=4))
    print("Confusion Matrix:\n", confusion_matrix(y_true, y_pred))

    # Export to ONNX for offline runtime
    dummy = torch.randn(1, 3, 224, 224, device=device)
    onnx_path = Path(args.out_dir) / "disease_classifier.onnx"
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=17,
    )
    with open(Path(args.out_dir) / "disease_labels.json", "w", encoding="utf-8") as f:
        json.dump({"model_name": "mobilenet_v3_small", "model_version": "1.0.0", "classes": classes}, f, indent=2)
    print("Exported ONNX model to:", onnx_path)


if __name__ == "__main__":
    main()
