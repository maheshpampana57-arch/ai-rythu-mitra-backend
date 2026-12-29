import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from fastapi.testclient import TestClient
from app import app, auth_store
from crop_diagnosis.organic_knowledge import (
    ORGANIC_METHODS,
    recommend_disease_specific_organic,
)
from crop_diagnosis.chemical_knowledge import (
    UNVERIFIED_CHEMICAL_MSG_TE,
    recommend_verified_chemicals,
)


class Milestone14AdvisoryTests(unittest.TestCase):
    def test_01_all_18_traditional_organic_methods_complete(self):
        self.assertEqual(len(ORGANIC_METHODS), 18)
        for mid, m in ORGANIC_METHODS.items():
            self.assertTrue(m["name_en"], mid)
            self.assertTrue(m["name_te"], mid)
            self.assertGreaterEqual(len(m["ingredients"]), 1, mid)
            self.assertGreaterEqual(len(m["preparation"]["steps_te"]), 1, mid)
            self.assertTrue(m["application"]["dosage_dilution"], mid)
            self.assertTrue(m["application"]["precautions"], mid)
            self.assertTrue(m["limitations"], mid)

    def test_02_10_mandatory_crop_pest_scenarios(self):
        scenarios = [
            ("Paddy", "Stem borer"),
            ("Paddy", "Leaf folder"),
            ("Banana", "Sigatoka"),
            ("Chilli", "Thrips"),
            ("Chilli", "Fruit borer"),
            ("Cotton", "Sucking pests"),
            ("Groundnut", "Leaf spot"),
            ("Maize", "Fall armyworm"),
            ("Tomato", "Fruit borer"),
            ("Brinjal", "Shoot and fruit borer"),
        ]
        seen_organic_titles = set()
        for crop, pest in scenarios:
            org = recommend_disease_specific_organic(crop, pest)
            self.assertTrue(org["confirmed"], f"{crop}-{pest}")
            self.assertGreaterEqual(len(org["recommendations"]), 2, f"{crop}-{pest}")
            self.assertLessEqual(len(org["recommendations"]), 3, f"{crop}-{pest}")
            seen_organic_titles.add(org["recommendations"][0]["title_en"])

            chem = recommend_verified_chemicals(crop, pest)
            self.assertTrue(chem["verified"], f"{crop}-{pest}")
            self.assertGreaterEqual(len(chem["products"]), 1, f"{crop}-{pest}")
            self.assertLessEqual(len(chem["products"]), 3, f"{crop}-{pest}")
            for p in chem["products"]:
                self.assertTrue(p["active_ingredient"])
                self.assertTrue(p["approved_dosage"])
                self.assertIsNotNone(p["phi_days"])
                self.assertTrue(p["ppe_safety"])
        # Ensure recommendations are genuinely crop/disease-specific, not identical
        self.assertGreaterEqual(len(seen_organic_titles), 7)

    def test_03_edge_cases_unknown_unverified_and_harvest_phi(self):
        # Unknown / Uncertain
        org_unk = recommend_disease_specific_organic("Unknown", "Unknown", uncertain=True)
        self.assertFalse(org_unk["confirmed"])
        self.assertEqual(org_unk["recommendations"], [])

        chem_unk = recommend_verified_chemicals("Unknown", "Unknown", uncertain=True)
        self.assertFalse(chem_unk["verified"])
        self.assertEqual(chem_unk["products"], [])

        # Unverified crop-pest -> exact Telugu fallback
        chem_none = recommend_verified_chemicals("Turmeric", "Unverified Rare Blight")
        self.assertFalse(chem_none["verified"])
        self.assertEqual(chem_none["message_te"], UNVERIFIED_CHEMICAL_MSG_TE)

        # Harvest approaching (1 day) blocks high-PHI chemicals on Banana Sigatoka (PHI 14/30)
        chem_phi = recommend_verified_chemicals("Banana", "Sigatoka", harvest_proximity_days=1)
        self.assertFalse(chem_phi["verified"])
        self.assertTrue(chem_phi.get("harvest_blocked"))

    def test_04_fastapi_endpoints_and_db_tables(self):
        client = TestClient(app)
        r_list = client.get("/api/organic/methods")
        self.assertEqual(r_list.status_code, 200)
        self.assertEqual(r_list.json()["count"], 18)

        r_one = client.get("/api/organic/methods/jeevamrutham?include_videos=false")
        self.assertEqual(r_one.status_code, 200)
        self.assertEqual(r_one.json()["method"]["name_en"], "Jeevamrutham")

        r_adv = client.post("/api/advisory/recommend", json={
            "crop": "Banana",
            "disease_or_pest": "Sigatoka",
            "growth_stage": "Vegetative",
        })
        self.assertEqual(r_adv.status_code, 200)
        data = r_adv.json()
        self.assertTrue(data["organic"]["confirmed"])
        self.assertTrue(data["chemical"]["verified"])
        self.assertEqual(len(data["comparison"]["rows"]), 5)

        # Verify M14 DB tables exist
        for tbl in ("organic_methods", "pesticide_products", "recommendation_history"):
            row = auth_store.db.fetchone(
                "SELECT name FROM sqlite_master WHERE type='table' AND name=?"
                if not auth_store.db.is_postgres else
                "SELECT tablename AS name FROM pg_tables WHERE tablename=?",
                (tbl,),
            )
            self.assertIsNotNone(row, f"Missing table {tbl}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
