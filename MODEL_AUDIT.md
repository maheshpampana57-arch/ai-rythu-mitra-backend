# MODEL AUDIT — AI RYTHU MITRA (MILESTONE 7)

## 1. Repository & Model File Inspection
Inspected `app.py`, `crop_diagnosis/analyzer.py`, `knowledge_base.json`, `static/js/offline.js`, `static/models/`, and `training/`.

### Actual Model Files Present on Disk
| Expected Path | Status | Details |
| :--- | :--- | :--- |
| `model.keras` | **MISSING** | Expected by `app.py` (`MODEL_PATH`); git-ignored (`*.keras` in `.gitignore`). |
| `static/models/model.json` | **MISSING** | Expected by `static/js/offline.js` (`tf.loadLayersModel('./models/model.json')`). |
| `static/models/group1-shard1of3.bin`..`3of3.bin` | **PRESENT** (9.69 MB total) | Orphaned TF.js weight shards without `model.json`, so `tf.loadLayersModel` cannot load them. |
| `training/*` | **EMPTY (0 bytes)** | `convert_to_tfjs.py`, `dataset_prep.py`, `requirements.txt`, `train_model.ipynb` are all 0-byte placeholders from upstream repo. |
| `static/models/rythu-mitra.glb` | **PRESENT** (42.7 MB) | User's 3D human assistant character (Draco-compressed GLB). |

## 2. Supported Crops & Diseases in `knowledge_base.json`
- **38 PlantVillage Classes** across 14 crops: Apple (4), Blueberry (1), Cherry (2), Corn/Maize (4), Grape (4), Orange (1), Peach (2), Bell Pepper / Chilli (2), Potato (3), Raspberry (1), Soybean (1), Squash (1), Strawberry (2), Tomato (10).
- **Missing Indian Crops**: Rice / Paddy, Cotton, Groundnut, Banana, Mango, Brinjal, Turmeric are **not** in the 38-class `knowledge_base.json` or the 8-class `MODEL_TO_KB_MAP`.

## 3. Why Previous Offline Inference Used Heuristics
1. `load_model()` in `app.py` returned `None` because `model.keras` was absent.
2. `loadModel()` in `static/js/offline.js` failed because `static/models/model.json` was absent.
3. Consequently, both backend and frontend always fell back to color/texture heuristics (`local_3stage_crop_constrained`).

## 4. Preprocessing & Runtime Constraints
- **Python Environment**: Python 3.12.10 on Windows (`tensorflow-cpu==2.15.0` does not ship wheels for Python 3.12 on Windows; `onnxruntime` is the recommended lightweight CPU runtime for Python 3.12 + mobile/edge).
- **Expected Preprocessing**: `224x224` RGB (`IMG_SIZE = (224, 224)`).

## 5. Existing Functionality Preserved
- `/predict`, `/api/health`, `/api/classes`, `/knowledge_base.json`, `/cropdoc`, `/api/diagnosis/*`, `/ws/voice`, `FarmerHistoryStore` (SQLite), and `RythuAvatar3D` are all preserved intact.
