"""
Dataset Preparation & Anti-Leakage Split Script (Milestone 7).
- Inspects a labeled agricultural image directory (`<dataset_root>/<class_name>/*.jpg`).
- Removes corrupted images and exact/near-duplicate images across splits using SHA-256 + 8x8 dHash.
- Produces stratified train / val / test manifests (`splits.json`) with class distribution report.
"""

import argparse
import hashlib
import json
import os
import random
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image


def compute_dhash(img: Image.Image, hash_size: int = 8) -> str:
    gray = img.convert("L").resize((hash_size + 1, hash_size), Image.LANCZOS)
    pixels = list(gray.getdata())
    bits = []
    for row in range(hash_size):
        offset = row * (hash_size + 1)
        for col in range(hash_size):
            bits.append("1" if pixels[offset + col] > pixels[offset + col + 1] else "0")
    return "".join(bits)


def scan_and_deduplicate(dataset_root: Path) -> Tuple[Dict[str, List[str]], Dict[str, int]]:
    seen_sha = set()
    seen_dhash = set()
    class_files: Dict[str, List[str]] = defaultdict(list)
    stats = {"total_seen": 0, "corrupted": 0, "duplicates": 0, "valid": 0}

    for class_dir in sorted(p for p in dataset_root.iterdir() if p.is_dir()):
        for img_path in sorted(class_dir.rglob("*")):
            if img_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            stats["total_seen"] += 1
            try:
                raw = img_path.read_bytes()
                sha = hashlib.sha256(raw).hexdigest()
                if sha in seen_sha:
                    stats["duplicates"] += 1
                    continue
                with Image.open(img_path) as im:
                    im.verify()
                with Image.open(img_path) as im:
                    dh = compute_dhash(im)
                if dh in seen_dhash:
                    stats["duplicates"] += 1
                    continue
                seen_sha.add(sha)
                seen_dhash.add(dh)
                class_files[class_dir.name].append(str(img_path))
                stats["valid"] += 1
            except Exception:
                stats["corrupted"] += 1

    return class_files, stats


def create_stratified_splits(
    class_files: Dict[str, List[str]],
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42,
) -> Dict[str, List[Tuple[str, str]]]:
    rng = random.Random(seed)
    splits = {"train": [], "val": [], "test": []}
    for cls_name, files in sorted(class_files.items()):
        shuffled = list(files)
        rng.shuffle(shuffled)
        n = len(shuffled)
        n_test = max(1, int(n * test_ratio)) if n >= 10 else 0
        n_val = max(1, int(n * val_ratio)) if n >= 5 else 0
        for p in shuffled[:n_test]:
            splits["test"].append((p, cls_name))
        for p in shuffled[n_test : n_test + n_val]:
            splits["val"].append((p, cls_name))
        for p in shuffled[n_test + n_val :]:
            splits["train"].append((p, cls_name))
    return splits


def main():
    parser = argparse.ArgumentParser(description="Prepare deduplicated crop/disease dataset splits.")
    parser.add_argument("--dataset-dir", required=True, help="Path to <class_name> image folders")
    parser.add_argument("--out", default="training/splits.json", help="Output manifest path")
    args = parser.parse_args()

    root = Path(args.dataset_dir)
    if not root.exists():
        raise FileNotFoundError(f"Dataset directory not found: {root}")

    class_files, stats = scan_and_deduplicate(root)
    splits = create_stratified_splits(class_files)

    manifest = {
        "stats": stats,
        "classes": sorted(class_files.keys()),
        "class_counts": {k: len(v) for k, v in sorted(class_files.items())},
        "splits": splits,
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print("Dataset prep complete:", stats)
    print("Split sizes:", {k: len(v) for k, v in splits.items()})
    print("Class distribution:", Counter({k: len(v) for k, v in class_files.items()}))


if __name__ == "__main__":
    main()
