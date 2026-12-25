"""
Crop Classifier Training Script (Milestone 11).
Architecture: MobileNetV3-Small (ImageNet-1K pretrained transfer learning).
Why MobileNetV3-Small:
  - ~2.5M parameters (~6-10 MB ONNX), ideal for low-latency CPU/mobile inference (<25 ms/img)
  - Hard-swish + Squeeze-and-Excite blocks preserve fine leaf texture & venation cues
  - Trains rapidly on RTX 3050 6GB GPU with clean CPU fallback.
"""

import argparse
import json
import os
import random
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np

if sys.platform == "win32":
    _scripts_dir = os.path.join(sys.prefix, "Scripts")
    if os.path.isdir(_scripts_dir):
        os.add_dll_directory(_scripts_dir)


def set_seed(seed: int = 42) -> None:
    random.seed(seed)
    np.random.seed(seed)
    import torch
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def main() -> None:
    parser = argparse.ArgumentParser(description="Train MobileNetV3-Small Crop Classifier.")
    parser.add_argument("--splits", default="training/splits_crop.json")
    parser.add_argument("--epochs", type=int, default=18)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--patience", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out-dir", default="models")
    parser.add_argument("--report-dir", default="training/reports")
    args = parser.parse_args()

    import torch
    import torch.nn as nn
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset
    from torchvision import models, transforms

    set_seed(args.seed)

    with open(args.splits, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    classes = manifest["classes"]
    cls_to_idx = {c: i for i, c in enumerate(classes)}

    class CropDataset(Dataset):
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
        transforms.RandomResizedCrop(224, scale=(0.65, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomVerticalFlip(p=0.2),
        transforms.RandomRotation(20),
        transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2, hue=0.04),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    eval_tfm = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    train_items = manifest["splits"]["train"]
    val_items = manifest["splits"]["val"]
    train_ds = CropDataset(train_items, train_tfm)
    val_ds = CropDataset(val_items, eval_tfm)

    train_dl = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=0)
    val_dl = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False, num_workers=0)

    # Inverse-frequency class weights for imbalance handling
    counts = Counter(lbl for _, lbl in train_items)
    total_train = sum(counts.values())
    weights = torch.tensor(
        [total_train / (len(classes) * max(1, counts[c])) for c in classes],
        dtype=torch.float32,
    )
    weights = torch.clamp(weights, min=0.5, max=4.0)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training Crop Classifier on {device} | classes={classes} | train={len(train_ds)} | val={len(val_ds)}")

    model = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
    model.classifier[3] = nn.Linear(model.classifier[3].in_features, len(classes))
    model = model.to(device)

    criterion = nn.CrossEntropyLoss(weight=weights.to(device), label_smoothing=0.05)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

    os.makedirs(args.out_dir, exist_ok=True)
    os.makedirs(args.report_dir, exist_ok=True)
    ckpt_path = Path(args.out_dir) / "best_crop_mobilenetv3.pt"

    best_val_acc = -1.0
    no_improve = 0
    history = []
    t_start = time.perf_counter()

    for epoch in range(1, args.epochs + 1):
        model.train()
        tr_loss, tr_correct, tr_total = 0.0, 0, 0
        for xb, yb in train_dl:
            xb, yb = xb.to(device), yb.to(device)
            optimizer.zero_grad()
            logits = model(xb)
            loss = criterion(logits, yb)
            loss.backward()
            optimizer.step()
            tr_loss += float(loss.item()) * len(yb)
            tr_correct += int((logits.argmax(dim=1) == yb).sum())
            tr_total += len(yb)

        scheduler.step()

        model.eval()
        va_loss, va_correct, va_total = 0.0, 0, 0
        with torch.no_grad():
            for xb, yb in val_dl:
                xb, yb = xb.to(device), yb.to(device)
                logits = model(xb)
                loss = criterion(logits, yb)
                va_loss += float(loss.item()) * len(yb)
                va_correct += int((logits.argmax(dim=1) == yb).sum())
                va_total += len(yb)

        tr_acc = tr_correct / max(1, tr_total)
        va_acc = va_correct / max(1, va_total)
        row = {
            "epoch": epoch,
            "train_loss": round(tr_loss / max(1, tr_total), 4),
            "train_acc": round(tr_acc, 4),
            "val_loss": round(va_loss / max(1, va_total), 4),
            "val_acc": round(va_acc, 4),
            "lr": round(optimizer.param_groups[0]["lr"], 6),
        }
        history.append(row)
        print(f"Epoch {epoch:02d}/{args.epochs} | train_acc={tr_acc:.4f} | val_acc={va_acc:.4f}")

        if va_acc > best_val_acc:
            best_val_acc = va_acc
            no_improve = 0
            torch.save({"state_dict": model.state_dict(), "classes": classes, "val_acc": va_acc}, ckpt_path)
        else:
            no_improve += 1
            if no_improve >= args.patience:
                print(f"Early stopping triggered at epoch {epoch} (best val_acc={best_val_acc:.4f})")
                break

    log_path = Path(args.report_dir) / "crop_training_log.json"
    with open(log_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "device": str(device),
                "seed": args.seed,
                "epochs_ran": len(history),
                "best_val_acc": round(best_val_acc, 4),
                "duration_sec": round(time.perf_counter() - t_start, 2),
                "classes": classes,
                "history": history,
            },
            f,
            indent=2,
        )
    print(f"Saved best checkpoint to {ckpt_path} and training log to {log_path}")


if __name__ == "__main__":
    main()
