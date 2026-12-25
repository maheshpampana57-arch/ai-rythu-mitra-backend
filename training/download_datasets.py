"""
Dataset Acquisition Script for AI Rythu Mitra (Milestone 11).
Downloads legitimate, publicly accessible agricultural datasets:
  1. aldrin233/RiceDiseases-DataSet (GitHub) — Rice leaf diseases (original photos only; rotated duplicates excluded)
  2. Project-AgML/banana_leaf_disease_classification (Hugging Face) — Banana
  3. Project-AgML/cotton_leaf_disease_classification (Hugging Face) — Cotton
  4. Project-AgML/groundnut_leaf_disease_classification (Hugging Face) — Groundnut
  5. Project-AgML/COLD_chili_leaf_disease_classification (Hugging Face) — Chilli
  6. Project-AgML/corn_maize_leaf_disease (Hugging Face) — Maize
  7. Project-AgML/tuta_absoluta_tomato_leaf_classification (Hugging Face) — Tomato

Normalizes images into:
  - data/datasets/prepared/crop/<CropName>/
  - data/datasets/prepared/disease/<CropName>___<DiseaseName>/
Records dataset sources, licenses, and raw counts in training/reports/dataset_sources.json.
"""

import argparse
import json
import re
import zipfile
from collections import Counter
from pathlib import Path
from typing import Dict, Optional, Tuple

import requests
from PIL import Image

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "datasets" / "raw"
PREP_CROP_DIR = BASE_DIR / "data" / "datasets" / "prepared" / "crop"
PREP_DISEASE_DIR = BASE_DIR / "data" / "datasets" / "prepared" / "disease"
REPORT_DIR = BASE_DIR / "training" / "reports"

RICE_ALDRIN_URL = "https://github.com/aldrin233/RiceDiseases-DataSet/archive/refs/heads/master.zip"

AGML_DATASETS = [
    ("Project-AgML/cotton_leaf_disease_classification", "Cotton"),
    ("Project-AgML/banana_leaf_disease_classification", "Banana"),
    ("Project-AgML/groundnut_leaf_disease_classification", "Groundnut"),
    ("Project-AgML/COLD_chili_leaf_disease_classification", "Chilli"),
    ("Project-AgML/corn_maize_leaf_disease", "Maize"),
    ("Project-AgML/tuta_absoluta_tomato_leaf_classification", "Tomato"),
]


def _safe_save_rgb(img: Image.Image, out_path: Path) -> bool:
    try:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        img.convert("RGB").save(out_path, format="JPEG", quality=92)
        return True
    except Exception:
        return False


def _clean_disease_name(raw_label: str, crop: str) -> str:
    s = re.sub(r"[_-]+", " ", raw_label).strip()
    low = s.lower()
    if "healthy" in low or "fresh" in low:
        return "Healthy"
    # Remove crop prefix if present
    s = re.sub(
        rf"^{re.escape(crop)}\s*(leaf)?\s*",
        "",
        s,
        flags=re.IGNORECASE,
    ).strip()
    s = re.sub(r"\bleaf\b$", "", s, flags=re.IGNORECASE).strip()
    return s.title() if s else "Diseased"


def download_rice_aldrin(sources_log: list) -> Dict[str, int]:
    print("Importing RiceDiseases-DataSet (aldrin233)...")
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = RAW_DIR / "RiceDiseases-DataSet-master.zip"
    extract_dir = RAW_DIR / "rice_aldrin"
    if not extract_dir.exists():
        if not zip_path.exists():
            resp = requests.get(RICE_ALDRIN_URL, timeout=120)
            resp.raise_for_status()
            zip_path.write_bytes(resp.content)
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(extract_dir)

    root = extract_dir / "RiceDiseases-DataSet-master"
    class_map = {
        "Bacterial leaf blight": "Bacterial Leaf Blight",
        "blast": "Leaf Blast",
        "brownspot": "Brown Spot",
    }
    counts: Counter = Counter()
    for raw_cls, disease in class_map.items():
        cls_dir = root / raw_cls
        if not cls_dir.exists():
            continue
        # Only import 'orig'/'Orig' folders to prevent rotated-duplicate leakage
        orig_dirs = [p for p in cls_dir.iterdir() if p.is_dir() and p.name.lower() == "orig"]
        for od in orig_dirs:
            for i, img_p in enumerate(sorted(od.iterdir())):
                if img_p.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                    continue
                try:
                    with Image.open(img_p) as im:
                        im.verify()
                    with Image.open(img_p) as im:
                        disease_key = f"Rice___{disease}"
                        fname = f"rice_aldrin_{raw_cls.replace(' ', '_')}_{i:05d}.jpg"
                        ok1 = _safe_save_rgb(im, PREP_CROP_DIR / "Rice" / fname)
                        ok2 = _safe_save_rgb(im, PREP_DISEASE_DIR / disease_key / fname)
                        if ok1 and ok2:
                            counts[disease_key] += 1
                except Exception:
                    continue

    sources_log.append({
        "name": "aldrin233/RiceDiseases-DataSet",
        "source": "https://github.com/aldrin233/RiceDiseases-DataSet",
        "license": "Public academic rice disease dataset (GitHub)",
        "type": "Field/leaf rice disease photographs (original unrotated subset)",
        "samples_imported": sum(counts.values()),
        "classes": dict(counts),
    })
    print(f"  RiceDiseases-DataSet imported: {sum(counts.values())} images across {len(counts)} classes")
    return dict(counts)


def download_agml_dataset(repo_id: str, crop: str, max_per_class: int, sources_log: list) -> Dict[str, int]:
    from datasets import load_dataset

    print(f"Downloading {repo_id} (crop={crop})...")
    ds_dict = load_dataset(repo_id)
    counts: Counter = Counter()
    saved_per_class: Counter = Counter()

    for split_name, ds in ds_dict.items():
        label_col = "label" if "label" in ds.column_names else ("labels" if "labels" in ds.column_names else None)
        img_col = "image" if "image" in ds.column_names else ("img" if "img" in ds.column_names else None)
        if not label_col or not img_col:
            continue
        label_feat = ds.features.get(label_col)
        label_names = getattr(label_feat, "names", None)

        for idx, row in enumerate(ds):
            raw_lbl = row[label_col]
            lbl_str = label_names[raw_lbl] if (label_names and isinstance(raw_lbl, int)) else str(raw_lbl)
            disease = _clean_disease_name(lbl_str, crop)
            disease_key = f"{crop}___{disease}"
            if max_per_class > 0 and saved_per_class[disease_key] >= max_per_class:
                continue
            im = row[img_col]
            if not isinstance(im, Image.Image):
                continue
            tag = repo_id.split("/")[-1][:18]
            fname = f"agml_{tag}_{split_name}_{idx:06d}.jpg"
            ok1 = _safe_save_rgb(im, PREP_CROP_DIR / crop / fname)
            ok2 = _safe_save_rgb(im, PREP_DISEASE_DIR / disease_key / fname)
            if ok1 and ok2:
                counts[disease_key] += 1
                saved_per_class[disease_key] += 1

    sources_log.append({
        "name": repo_id,
        "source": f"https://huggingface.co/datasets/{repo_id}",
        "license": "Open agricultural dataset via Project-AgML (Hugging Face)",
        "type": "Curated agricultural leaf classification dataset",
        "crop": crop,
        "samples_imported": sum(counts.values()),
        "classes": dict(counts),
    })
    print(f"  {repo_id} imported: {sum(counts.values())} images across {len(counts)} classes")
    return dict(counts)


def main() -> None:
    parser = argparse.ArgumentParser(description="Acquire public crop and disease datasets.")
    parser.add_argument("--max-per-class", type=int, default=250, help="Max images per disease class")
    args = parser.parse_args()

    sources_log = []
    download_rice_aldrin(sources_log)

    for repo_id, crop in AGML_DATASETS:
        try:
            download_agml_dataset(repo_id, crop, args.max_per_class, sources_log)
        except Exception as exc:
            print(f"Warning: failed to import {repo_id}: {exc}")
            sources_log.append({"name": repo_id, "crop": crop, "error": str(exc)})

    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = REPORT_DIR / "dataset_sources.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(sources_log, f, indent=2, ensure_ascii=False)
    print(f"Saved dataset source report to {out_file}")


if __name__ == "__main__":
    main()
