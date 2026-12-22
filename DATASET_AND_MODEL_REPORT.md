# DATASET AND MODEL REPORT — AI RYTHU MITRA (MILESTONE 7)

## 1. Training & Inference Architecture
- **Runtime**: `onnxruntime` (CPUExecutionProvider) selected for Python 3.12 compatibility on Windows and lightweight offline smartphone/edge deployment.
- **Model Architecture**: Two-stage **MobileNetV3-Small** transfer-learning pipeline (`224x224` RGB, ImageNet normalization, temperature-scaled softmax calibration):
  1. **Stage 2 Crop Classifier**: `models/crop_classifier.onnx` + `models/crop_labels.json`
  2. **Stage 3 Crop-Constrained Disease Classifier**: `models/disease_classifier.onnx` + `models/disease_labels.json`
- **Training Scripts**:
  - `training/dataset_prep.py`: SHA-256 + 8x8 dHash duplicate removal across splits to prevent data leakage, corrupted-image filtering, and stratified 70/15/15 train/val/test manifest (`training/splits.json`).
  - `training/train_crop_and_disease.py`: Transfer learning with label smoothing, RandomResizedCrop/ColorJitter augmentation, Precision/Recall/F1 + Confusion Matrix evaluation, and ONNX opset-17 export.

## 2. Recommended Verified Datasets
| Crop | Recommended Public Dataset | License / Source | Notes |
| :--- | :--- | :--- | :--- |
| Tomato, Potato, Bell Pepper, Maize | PlantVillage | CC0 / Public Domain | Lab-style single-leaf images; combine with field data for generalization. |
| Field Crops (Tomato, Bell Pepper, Corn, etc.) | PlantDoc | CC BY 4.0 | Real field backgrounds; smaller sample count. |
| Rice / Paddy | Mendeley Rice Leaf Diseases / Dhan-Shomadhan | CC BY 4.0 | Covers Bacterial Blight, Brown Spot, Leaf Blast. |
| Cotton | Cotton Leaf Disease Dataset (Kaggle / Mendeley) | CC BY 4.0 | Covers Bacterial Blight, Curl Virus, Fussarium Wilt. |
| Chilli / Groundnut / Turmeric | ICAR / State Agricultural University (PJTSAU / TNAU) | Research / Extension | Requires local field dataset collection & expert labeling. |

## 3. Current Workspace Training Status (Honest Reporting)
- `onnxruntime` and `scikit-learn` are installed and `OnnxCropDiseaseRunner` is integrated into `crop_diagnosis/analyzer.py` and `/api/health`.
- **No raw training image dataset is present in this workspace**, so `models/crop_classifier.onnx` and `models/disease_classifier.onnx` have **not** been trained yet (`crop_model_loaded: false`, `disease_model_loaded: false`).
- Per Milestone 7 rules, no fake model weights or fabricated accuracy metrics were generated. Once you place a labeled dataset under `dataset/`, run:
  ```powershell
  .\.venv\Scripts\python.exe training\dataset_prep.py --dataset-dir dataset
  .\.venv\Scripts\python.exe training\train_crop_and_disease.py --splits training\splits.json
  ```
