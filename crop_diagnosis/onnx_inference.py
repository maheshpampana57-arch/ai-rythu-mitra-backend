"""
Offline ONNX Runtime Inference Engine (Milestone 7).
Loads `models/crop_classifier.onnx` and `models/disease_classifier.onnx` when present,
runs calibrated 224x224 ImageNet-normalized inference, and reports honest model status
if trained `.onnx` artifacts are not yet available.
"""

import io
import json
import os
import sys
import time
from typing import Any, Dict, List, Optional

import numpy as np
from PIL import Image


class OnnxCropDiseaseRunner:
    """Runs real local ONNX ML inference when trained models are present."""

    MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)

    def __init__(self, models_dir: Optional[str] = None) -> None:
        base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        self.models_dir = models_dir or os.path.join(base_dir, "models")
        self.crop_sess = None
        self.disease_sess = None
        self.crop_labels: List[str] = []
        self.disease_labels: List[str] = []
        self.model_version = "untrained"
        self.ort_available = False
        self.load_time_ms = 0.0
        self._try_load()

    def _try_load(self) -> None:
        t_load = time.perf_counter()
        try:
            if sys.platform == "win32":
                scripts_dir = os.path.join(sys.prefix, "Scripts")
                if os.path.isdir(scripts_dir):
                    os.add_dll_directory(scripts_dir)
            import onnxruntime as ort
            self.ort_available = True
        except ImportError:
            self.ort_available = False
            return

        crop_onnx = os.path.join(self.models_dir, "crop_classifier.onnx")
        crop_meta = os.path.join(self.models_dir, "crop_classes.json")
        if not os.path.exists(crop_meta):
            crop_meta = os.path.join(self.models_dir, "crop_labels.json")

        dis_onnx = os.path.join(self.models_dir, "disease_classifier.onnx")
        dis_meta = os.path.join(self.models_dir, "disease_classes.json")
        if not os.path.exists(dis_meta):
            dis_meta = os.path.join(self.models_dir, "disease_labels.json")

        if os.path.exists(crop_onnx) and os.path.exists(crop_meta):
            self.crop_sess = ort.InferenceSession(crop_onnx, providers=["CPUExecutionProvider"])
            with open(crop_meta, "r", encoding="utf-8") as f:
                meta = json.load(f)
                self.crop_labels = meta.get("classes", [])

        if os.path.exists(dis_onnx) and os.path.exists(dis_meta):
            self.disease_sess = ort.InferenceSession(dis_onnx, providers=["CPUExecutionProvider"])
            with open(dis_meta, "r", encoding="utf-8") as f:
                meta = json.load(f)
                self.disease_labels = meta.get("classes", [])
                self.model_version = meta.get("model_version", "1.0.0")

        self.load_time_ms = round((time.perf_counter() - t_load) * 1000, 2)

    def status(self) -> Dict[str, Any]:
        return {
            "onnxruntime_installed": self.ort_available,
            "crop_model_loaded": self.crop_sess is not None,
            "disease_model_loaded": self.disease_sess is not None,
            "crop_classes_count": len(self.crop_labels),
            "disease_classes_count": len(self.disease_labels),
            "load_time_ms": self.load_time_ms,
            "model_version": self.model_version,
            "models_dir": self.models_dir,
        }

    @classmethod
    def preprocess_224(cls, image_bytes: bytes) -> np.ndarray:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        min_dim, max_dim = min(w, h), max(w, h)
        if min_dim > 0 and (max_dim / float(min_dim)) > 1.35:
            left = (w - min_dim) // 2
            top = (h - min_dim) // 2
            img = img.crop((left, top, left + min_dim, top + min_dim))
        img = img.resize((224, 224), Image.LANCZOS)
        arr = np.array(img, dtype=np.float32) / 255.0
        arr = (arr - cls.MEAN) / cls.STD
        chw = np.transpose(arr, (2, 0, 1))
        return np.expand_dims(chw, axis=0).astype(np.float32)

    @staticmethod
    def _softmax(logits: np.ndarray, temperature: float = 1.2) -> np.ndarray:
        scaled = logits / max(0.1, temperature)
        scaled = scaled - np.max(scaled)
        e = np.exp(scaled)
        return e / np.sum(e)

    def predict_crop(self, image_bytes: bytes) -> Optional[Dict[str, Any]]:
        if not self.crop_sess or not self.crop_labels:
            return None
        t0 = time.perf_counter()
        x = self.preprocess_224(image_bytes)
        inp_name = self.crop_sess.get_inputs()[0].name
        logits = self.crop_sess.run(None, {inp_name: x})[0][0]
        probs = self._softmax(logits)
        top_idx = np.argsort(probs)[::-1][:3]
        return {
            "inference_ms": round((time.perf_counter() - t0) * 1000, 2),
            "candidates": [
                {"crop": self.crop_labels[int(i)], "confidence_percent": round(float(probs[int(i)]) * 100, 2)}
                for i in top_idx
            ],
        }

    def predict_disease(self, image_bytes: bytes, crop_filter: str = "") -> Optional[Dict[str, Any]]:
        if not self.disease_sess or not self.disease_labels:
            return None
        t0 = time.perf_counter()
        x = self.preprocess_224(image_bytes)
        inp_name = self.disease_sess.get_inputs()[0].name
        logits = self.disease_sess.run(None, {inp_name: x})[0][0]
        # Constrain probabilities to the identified crop when matching labels exist
        indices = list(range(len(self.disease_labels)))
        if crop_filter:
            cf = crop_filter.lower().split("/")[0].strip()
            filtered = [i for i in indices if self.disease_labels[i].lower().startswith(f"{cf}___")]
            if filtered:
                indices = filtered

        sub_logits = np.array([logits[i] for i in indices], dtype=np.float32)
        sub_probs = self._softmax(sub_logits)
        ranked_pairs = sorted(zip(indices, sub_probs), key=lambda p: float(p[1]), reverse=True)[:3]
        return {
            "inference_ms": round((time.perf_counter() - t0) * 1000, 2),
            "model_name": "mobilenet_v3_small_onnx",
            "model_version": self.model_version,
            "top_predictions": [
                {"class_name": self.disease_labels[i], "confidence": float(p), "confidence_percent": round(float(p) * 100, 2)}
                for i, p in ranked_pairs
            ],
        }
