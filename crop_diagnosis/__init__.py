"""Online Crop Diagnosis, Auth/Profile, Farmer History & Video Package."""

from .advisory import get_crop_lifecycle, plan_next_crop
from .analyzer import CropDiagnosisEngine
from .auth_store import AuthAndProfileStore
from .chemical_knowledge import (
    build_organic_vs_chemical_comparison,
    recommend_verified_chemicals,
)
from .history_store import FarmerHistoryStore
from .organic_knowledge import (
    get_organic_method,
    list_organic_methods,
    recommend_disease_specific_organic,
)
from .videos import ReferenceVideoService

__all__ = [
    "AuthAndProfileStore",
    "CropDiagnosisEngine",
    "FarmerHistoryStore",
    "ReferenceVideoService",
    "build_organic_vs_chemical_comparison",
    "get_crop_lifecycle",
    "get_organic_method",
    "list_organic_methods",
    "plan_next_crop",
    "recommend_disease_specific_organic",
    "recommend_verified_chemicals",
]
