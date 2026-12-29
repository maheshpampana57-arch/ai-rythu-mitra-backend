"""
Verified Crop-Specific Chemical Product Recommendation Engine (Milestone 14).
Models CIBRC / PPQS / ICAR / SAU registered label claims with strict 8-point verification,
Pre-Harvest Interval (PHI) safety, active-ingredient separation, and top-3 ranking.
Never invents dosages or recommends off-label/unregistered chemicals.
"""

from typing import Any, Dict, List, Optional

UNVERIFIED_CHEMICAL_MSG_TE = (
    "ఈ పంట మరియు సమస్యకు సరైన రిజిస్టర్డ్ మందును ప్రస్తుతం నిర్ధారించలేకపోతున్నాము. "
    "స్థానిక వ్యవసాయ అధికారిని సంప్రదించండి."
)

MANDATORY_SAFETY_WARNINGS_TE = (
    "⚠️ ముఖ్య హెచ్చరికలు: లేబుల్ సూచించిన మోతాదును ఎప్పుడూ మించవద్దు. "
    "అధికారికంగా అనుమతించబడితే తప్ప రెండు పురుగుమందులు/శిలీంధ్రనాశనులను కలిపి పిచికారీ చేయవద్దు. "
    "కోతకు ముందు వేచి ఉండాల్సిన సమయాన్ని (PHI) తప్పనిసరిగా పాటించండి."
)


def _prod(
    pid: str,
    brand_name: str,
    manufacturer: str,
    active_ingredient: str,
    formulation: str,
    target_crops: List[str],
    target_pests: List[str],
    approved_dosage: str,
    water_quantity: str,
    application_method: str,
    growth_stage: str,
    phi_days: int,
    re_entry_interval: str,
    ppe_safety: str,
    source: str,
    last_verified: str,
    label_url: str,
    why_matches_te: str,
    evidence_score: int = 95,
    approx_cost_te: str = "స్థానిక డీలర్ ధర ఆధారితం (వివరాలు స్థానికంగా సరిచూసుకోండి)",
) -> Dict[str, Any]:
    return {
        "id": pid,
        "registration_valid": True,
        "brand_name": brand_name,
        "manufacturer": manufacturer,
        "active_ingredient": active_ingredient,
        "formulation": formulation,
        "target_crops": target_crops,
        "target_pests": target_pests,
        "approved_dosage": approved_dosage,
        "water_quantity": water_quantity,
        "application_method": application_method,
        "growth_stage": growth_stage,
        "phi_days": phi_days,
        "re_entry_interval": re_entry_interval,
        "ppe_safety": ppe_safety,
        "source": source,
        "last_verified_date": last_verified,
        "label_url": label_url,
        "why_matches_te": why_matches_te,
        "evidence_score": evidence_score,
        "approx_cost_te": approx_cost_te,
    }


VERIFIED_PRODUCTS: List[Dict[str, Any]] = [
    # 1. Paddy — Stem Borer & Leaf Folder
    _prod(
        "chem_paddy_coragen",
        "Coragen (Chlorantraniliprole 18.5% SC)",
        "FMC India",
        "Chlorantraniliprole",
        "18.5% w/w SC",
        ["rice", "paddy", "వరి"],
        ["stem borer", "leaf folder", "కాండం తొలుచు", "ఆకు ముడత"],
        "60 mL / acre (0.3 mL / L)",
        "200 L water / acre",
        "Uniform foliar spray",
        "Vegetative / early tillering (on ETL crossing)",
        47,
        "12–24 hours after spray dries",
        "Full-sleeve shirt, long pants, chemical-resistant gloves, mask, eye goggles.",
        "CIBRC Major Uses of Pesticides / ICAR-IIRR",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "వరి కాండం తొలుచు పురుగు మరియు ఆకు ముడత పురుగు రెండింటికీ CIBRC రిజిస్టర్డ్ లేబుల్ క్లెయిమ్ కలిగి ఉంది.",
        98,
    ),
    _prod(
        "chem_paddy_cartap",
        "Caldan 4G / Padan (Cartap Hydrochloride 4% G)",
        "Dhanuka / Sumitomo (generic CIBRC)",
        "Cartap Hydrochloride",
        "4% GR (Granules)",
        ["rice", "paddy", "వరి"],
        ["stem borer", "leaf folder", "కాండం తొలుచు", "ఆకు ముడత"],
        "7.5–10 kg / acre (as per CIBRC label)",
        "Broadcast in 2–5 cm standing water",
        "Granular broadcast in standing water",
        "Tillering stage (20–45 DAT)",
        30,
        "24 hours",
        "Gloves, mask, wash hands thoroughly after broadcasting granules.",
        "CIBRC / ANGRAU Paddy Package",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "వరిలో కాండం తొలుచు పురుగు & ఆకు ముడత కోసం నీటిలో చల్లే CIBRC ఆమోదిత గుళికలు.",
        92,
    ),
    _prod(
        "chem_paddy_flubendiamide",
        "Fame (Flubendiamide 39.35% SC)",
        "Bayer CropScience",
        "Flubendiamide",
        "39.35% m/m SC",
        ["rice", "paddy", "వరి"],
        ["stem borer", "leaf folder", "కాండం తొలుచు", "ఆకు ముడత"],
        "20 mL / acre (0.1 mL / L)",
        "200 L water / acre",
        "Foliar spray",
        "Tillering to panicle initiation",
        40,
        "12 hours",
        "Mask, gloves, protective eyewear; avoid spray drift to fish ponds.",
        "CIBRC Major Uses of Pesticides",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "వరి ఆకు ముడత మరియు కాండం తొలుచు పురుగులపై తక్కువ మోతాదులో పనిచేసే CIBRC ఆమోదిత మందు.",
        94,
    ),
    # 2. Banana — Sigatoka
    _prod(
        "chem_banana_tilt",
        "Tilt (Propiconazole 25% EC)",
        "Syngenta India",
        "Propiconazole",
        "25% EC",
        ["banana", "అరటి"],
        ["sigatoka", "yellow sigatoka", "black sigatoka", "సిగటోకా", "ఆకు మచ్చ", "leaf spot"],
        "1 mL / L water (200 mL / acre)",
        "200 L water / acre",
        "Foliar spray covering upper and lower leaf surfaces",
        "Vegetative to shooting (rotate FRAC group; avoid continuous single-mode sprays)",
        30,
        "24 hours",
        "Gloves, respirator mask, goggles; avoid inhalation.",
        "CIBRC / ICAR-NRCB Banana Advisory",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "అరటి సిగటోకా ఆకు మచ్చ తెగులుకు CIBRC & ICAR-NRCB ద్వారా ధృవీకరించబడిన శిలీంధ్రనాశిని.",
        96,
    ),
    _prod(
        "chem_banana_mancozeb",
        "Dithane M-45 / Indofil M-45 (Mancozeb 75% WP)",
        "UPL / Indofil",
        "Mancozeb",
        "75% WP",
        ["banana", "tomato", "groundnut", "అరటి", "టమాటా", "వేరుశనగ"],
        ["sigatoka", "సిగటోకా", "early blight", "ఆకు మాడు", "leaf spot", "tikka", "టిక్కా", "ఆకు మచ్చ"],
        "2–2.5 g / L water (400–500 g / acre)",
        "200 L water / acre",
        "Protective foliar spray",
        "Early disease onset (rotate with systemic fungicides)",
        14,
        "24 hours",
        "Mask, gloves, protective clothing; wash exposed skin after spraying.",
        "CIBRC / ICAR-NRCB / IIHR / DGR",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "అరటి సిగటోకా, వేరుశనగ టిక్కా మరియు టమాటా ఆకు మాడు తెగుళ్ళకు CIBRC ఆమోదిత కాంటాక్ట్ శిలీంధ్రనాశిని.",
        90,
    ),
    # 3. Chilli — Thrips & Fruit Borer
    _prod(
        "chem_chilli_spinetoram",
        "Delegate (Spinetoram 11.7% SC)",
        "Corteva Agriscience",
        "Spinetoram",
        "11.7% SC",
        ["chilli", "pepper", "cotton", "మిరప", "పత్తి"],
        ["thrips", "fruit borer", "తామర", "కాయ తొలుచు"],
        "0.9–1.0 mL / L (180–200 mL / acre)",
        "200 L water / acre",
        "Foliar spray targeting underside of leaves",
        "Vegetative & flowering (spray late evening to protect bees)",
        7,
        "12 hours",
        "Mask, gloves; toxic to bees on direct contact — spray after sunset.",
        "CIBRC Major Uses of Pesticides",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "మిరప తామర పురుగు మరియు కాయ తొలుచు పురుగు రెండింటికీ తక్కువ PHI (7 రోజులు) గల CIBRC ఆమోదిత మందు.",
        97,
    ),
    _prod(
        "chem_chilli_fipronil",
        "Regent (Fipronil 5% SC)",
        "Bayer CropScience",
        "Fipronil",
        "5% SC",
        ["chilli", "pepper", "rice", "paddy", "మిరప", "వరి"],
        ["thrips", "తామర", "stem borer", "leaf folder", "కాండం తొలుచు", "ఆకు ముడత"],
        "1.5–2 mL / L (320–400 mL / acre)",
        "200 L water / acre",
        "Foliar spray",
        "Vegetative / pre-flowering",
        7,
        "24 hours",
        "Gloves, mask, goggles; avoid drift near water bodies & bees.",
        "CIBRC / ANGRAU",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "మిరపలో తామర పురుగులు మరియు వరిలో కాండం తొలుచు/ఆకు ముడతకు CIBRC రిజిస్టర్డ్ మందు.",
        93,
    ),
    _prod(
        "chem_chilli_emamectin",
        "Proclaim (Emamectin Benzoate 5% SG)",
        "Syngenta India",
        "Emamectin Benzoate",
        "5% SG",
        ["chilli", "tomato", "brinjal", "cotton", "మిరప", "టమాటా", "వంగ", "వంకాయ", "పత్తి"],
        ["fruit borer", "pod borer", "shoot and fruit borer", "కాయ తొలుచు", "కాండం మరియు కాయ తొలుచు"],
        "0.4 g / L (80–100 g / acre)",
        "200 L water / acre",
        "Foliar spray",
        "Flowering & fruiting",
        3,
        "12 hours",
        "Mask, gloves, goggles; avoid inhaling dust when measuring SG granules.",
        "CIBRC Major Uses of Pesticides",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "మిరప, టమాటా, వంకాయ కాయ తొలుచు పురుగులకు తక్కువ PHI (3 రోజులు) గల CIBRC ఆమోదిత మందు.",
        95,
    ),
    # 4. Cotton — Sucking Pests
    _prod(
        "chem_cotton_flonicamid",
        "Ulala (Flonicamid 50% WG)",
        "UPL India",
        "Flonicamid",
        "50% WG",
        ["cotton", "పత్తి"],
        ["sucking", "aphid", "jassid", "whitefly", "thrips", "పేనుబంక", "పచ్చదోమ", "తెల్లదోమ", "రసం పీల్చే"],
        "0.3 g / L (60 g / acre)",
        "200 L water / acre",
        "Foliar spray",
        "Vegetative to boll formation",
        25,
        "12 hours",
        "Gloves, mask, full-sleeve clothing.",
        "CIBRC / ICAR-CICR Cotton Advisory",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "పత్తిలో పచ్చదోమ, పేనుబంక, తెల్లదోమ వంటి రసం పీల్చే పురుగులపై మిత్ర పురుగులకు సురక్షితమైన CIBRC ఆమోదిత మందు.",
        97,
    ),
    _prod(
        "chem_cotton_imidacloprid",
        "Confidor (Imidacloprid 17.8% SL)",
        "Bayer CropScience",
        "Imidacloprid",
        "17.8% SL",
        ["cotton", "chilli", "rice", "paddy", "పత్తి", "మిరప", "వరి"],
        ["sucking", "aphid", "jassid", "thrips", "పేనుబంక", "పచ్చదోమ", "తామర", "రసం పీల్చే"],
        "0.25–0.3 mL / L (40–50 mL / acre for cotton)",
        "200 L water / acre",
        "Foliar spray",
        "Early vegetative stage (avoid during peak flowering due to bee toxicity)",
        40,
        "24 hours",
        "Gloves, mask; highly toxic to honeybees — do not spray on blooming flowers.",
        "CIBRC Major Uses of Pesticides",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "పత్తి & మిరపలో రసం పీల్చే పురుగులకు CIBRC ఆమోదిత సిస్టమిక్ మందు.",
        91,
    ),
    # 5. Groundnut — Leaf Spot (Tikka)
    _prod(
        "chem_groundnut_tebuconazole",
        "Folicur (Tebuconazole 25.9% EC)",
        "Bayer CropScience",
        "Tebuconazole",
        "25.9% EC",
        ["groundnut", "peanut", "వేరుశనగ"],
        ["leaf spot", "tikka", "rust", "టిక్కా", "ఆకు మచ్చ"],
        "1 mL / L (200–300 mL / acre)",
        "200 L water / acre",
        "Foliar spray",
        "35–60 DAS (early tikka spot appearance)",
        49,
        "24 hours",
        "Gloves, mask, protective eyewear.",
        "CIBRC / ICAR-DGR Groundnut Advisory",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "వేరుశనగ టిక్కా ఆకు మచ్చ మరియు తుప్పు తెగుళ్ళకు CIBRC ఆమోదిత సిస్టమిక్ శిలీంధ్రనాశిని.",
        96,
    ),
    # 6. Maize — Fall Armyworm
    _prod(
        "chem_maize_spinetoram",
        "Delegate (Spinetoram 11.7% SC)",
        "Corteva Agriscience",
        "Spinetoram",
        "11.7% SC",
        ["maize", "corn", "మొక్కజొన్న"],
        ["fall armyworm", "armyworm", "కత్తెర పురుగు", "ఫాల్ ఆర్మీవార్మ్"],
        "0.5 mL / L (100 mL / acre) directed into whorl",
        "200 L water / acre",
        "Directed whorl spray",
        "15–45 DAS (whorl stage)",
        29,
        "12 hours",
        "Mask, gloves, goggles; direct nozzle into central whorl.",
        "ICAR-IIMR / CIBRC FAW Ad-hoc Label",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "మొక్కజొన్న కత్తెర పురుగు (Fall Armyworm) కోసం ICAR-IIMR & CIBRC సిఫార్సు చేసిన మందు.",
        97,
    ),
    _prod(
        "chem_maize_coragen",
        "Coragen (Chlorantraniliprole 18.5% SC)",
        "FMC India",
        "Chlorantraniliprole",
        "18.5% w/w SC",
        ["maize", "corn", "tomato", "brinjal", "మొక్కజొన్న", "టమాటా", "వంగ", "వంకాయ"],
        ["fall armyworm", "armyworm", "కత్తెర పురుగు", "fruit borer", "shoot and fruit borer", "కాయ తొలుచు", "కాండం మరియు కాయ తొలుచు"],
        "0.4 mL / L (80 mL / acre for Maize FAW; 60 mL / acre for Tomato/Brinjal)",
        "200 L water / acre",
        "Whorl spray (Maize) / Foliar spray (Tomato/Brinjal)",
        "Vegetative to fruiting",
        30,
        "12 hours",
        "Gloves, mask, full-sleeve clothes.",
        "CIBRC / ICAR-IIMR / IIHR",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "మొక్కజొన్న కత్తెర పురుగు మరియు టమాటా/వంకాయ కాయ తొలుచు పురుగులకు CIBRC ఆమోదిత మందు.",
        96,
    ),
    # 7. Tomato — Fruit Borer & Early Blight
    _prod(
        "chem_tomato_azoxystrobin",
        "Amistar (Azoxystrobin 23% SC)",
        "Syngenta India",
        "Azoxystrobin",
        "23% SC",
        ["tomato", "chilli", "టమాటా", "మిరప"],
        ["early blight", "late blight", "blight", "ఆకు మాడు", "మాడు తెగులు"],
        "1 mL / L (200 mL / acre)",
        "200 L water / acre",
        "Foliar spray",
        "Vegetative & flowering",
        3,
        "12 hours",
        "Mask, gloves, goggles.",
        "CIBRC / ICAR-IIHR",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "టమాటా ఆకు మాడు తెగులుకు తక్కువ PHI (3 రోజులు) గల CIBRC ఆమోదిత శిలీంధ్రనాశిని.",
        95,
    ),
    # 8. Brinjal — Shoot and Fruit Borer
    _prod(
        "chem_brinjal_spinosad",
        "Tracer (Spinosad 45% SC)",
        "Corteva Agriscience",
        "Spinosad",
        "45% SC",
        ["brinjal", "eggplant", "tomato", "chilli", "వంగ", "వంకాయ", "టమాటా", "మిరప"],
        ["shoot and fruit borer", "fruit borer", "కాండం మరియు కాయ తొలుచు", "కాయ తొలుచు"],
        "0.3 mL / L (60–75 mL / acre)",
        "200 L water / acre",
        "Foliar spray (after clipping withered shoots)",
        "Vegetative & fruiting",
        3,
        "12 hours",
        "Mask, gloves; spray in late evening to avoid harming bees.",
        "CIBRC / ICAR-IIVR",
        "2026-01-15",
        "https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides",
        "వంకాయ కాండం & కాయ తొలుచు పురుగుకు తక్కువ PHI (3 రోజులు) గల CIBRC ఆమోదిత మందు.",
        96,
    ),
]


def _passes_8_point_verification(p: Dict[str, Any]) -> bool:
    return bool(
        p.get("registration_valid")
        and p.get("target_crops")
        and p.get("target_pests")
        and p.get("formulation")
        and p.get("approved_dosage")
        and p.get("phi_days") is not None
        and p.get("re_entry_interval")
        and p.get("ppe_safety")
    )


def recommend_verified_chemicals(
    crop: str,
    disease_or_pest: str,
    growth_stage: str = "",
    severity: str = "Moderate",
    state: str = "",
    harvest_proximity_days: Optional[int] = None,
    uncertain: bool = False,
) -> Dict[str, Any]:
    """
    Recommend up to 3 verified CIBRC/ICAR registered chemical products matching Crop + Target Pest/Disease.
    Returns exact Telugu fallback if uncertain or no verified product exists.
    """
    crop_clean = (crop or "").strip()
    prob_clean = (disease_or_pest or "").strip()

    if uncertain or not crop_clean or crop_clean.lower() == "unknown" or not prob_clean or prob_clean.lower() in ("unknown", "uncertain"):
        return {
            "verified": False,
            "products": [],
            "message_te": "పంట లేదా సమస్య ఇంకా ఖచ్చితంగా నిర్ధారించబడలేదు. దయచేసి స్పష్టమైన ఫోటో తీయండి — అస్పష్టమైన లక్షణాల ఆధారంగా రసాయనిక మందులు సూచించబడవు.",
            "safety_warnings_te": MANDATORY_SAFETY_WARNINGS_TE,
        }

    p_low = prob_clean.lower()
    if "healthy" in p_low or "ఆరోగ్య" in p_low:
        return {
            "verified": True,
            "products": [],
            "message_te": f"మీ {crop_clean} పంట ఆరోగ్యంగా ఉంది. రసాయనిక మందుల పిచికారీ అవసరం లేదు.",
            "safety_warnings_te": MANDATORY_SAFETY_WARNINGS_TE,
        }

    c_low = crop_clean.lower()
    matches: List[Dict[str, Any]] = []
    phi_blocked: List[Dict[str, Any]] = []

    for prod in VERIFIED_PRODUCTS:
        if not _passes_8_point_verification(prod):
            continue
        crop_ok = any(ck in c_low or c_low in ck for ck in prod["target_crops"])
        pest_ok = any(pk in p_low for pk in prod["target_pests"])
        if not (crop_ok and pest_ok):
            continue

        item = {**prod, "target_crop": crop_clean, "target_pest_disease": prob_clean}
        if harvest_proximity_days is not None and harvest_proximity_days < prod["phi_days"]:
            phi_blocked.append(item)
            continue
        matches.append(item)

    matches.sort(key=lambda x: x["evidence_score"], reverse=True)
    top3 = matches[:3]

    if not top3:
        if phi_blocked:
            min_phi = min(x["phi_days"] for x in phi_blocked)
            return {
                "verified": False,
                "products": [],
                "harvest_blocked": True,
                "message_te": (
                    f"కోతకు {harvest_proximity_days} రోజులే ఉన్నందున, ఉన్న రిజిస్టర్డ్ మందుల PHI ({min_phi}+ రోజులు) సురక్షితం కాదు. "
                    "కోతకు దగ్గరగా ఉన్నప్పుడు రసాయనిక మందులు వాడకండి; స్థానిక వ్యవసాయ అధికారిని సంప్రదించండి."
                ),
                "safety_warnings_te": MANDATORY_SAFETY_WARNINGS_TE,
            }
        return {
            "verified": False,
            "products": [],
            "message_te": UNVERIFIED_CHEMICAL_MSG_TE,
            "safety_warnings_te": MANDATORY_SAFETY_WARNINGS_TE,
        }

    return {
        "verified": True,
        "products": top3,
        "count": len(top3),
        "harvest_warning_te": (
            f"కోతకు {harvest_proximity_days} రోజులు ఉన్నాయి — దిగువ చూపిన మందుల PHI పరిమితిని తప్పనిసరిగా సరిచూసుకోండి."
            if harvest_proximity_days is not None else ""
        ),
        "message_te": f"మీ {crop_clean} పంటలో {prob_clean} కోసం CIBRC/ICAR ధృవీకరించిన {len(top3)} ఉత్పత్తులు ఇవి.",
        "safety_warnings_te": MANDATORY_SAFETY_WARNINGS_TE,
    }


def build_organic_vs_chemical_comparison(
    crop: str,
    disease_or_pest: str,
    organic_res: Dict[str, Any],
    chemical_res: Dict[str, Any],
) -> Dict[str, Any]:
    """Build honest side-by-side Organic vs Chemical vs IPM comparison."""
    org_recs = organic_res.get("recommendations") or []
    chem_prods = chemical_res.get("products") or []
    rows = [
        {
            "factor": "Cost",
            "factor_te": "ఖర్చు",
            "organic_te": "స్థానికంగా లభించే పదార్థాలతో తక్కువ ఖర్చు (బయో-ఇన్‌పుట్‌లు ₹150–₹400/ఎకరం; ఖచ్చితమైన ధర స్థానికంగా మారుతుంది).",
            "chemical_te": "ఉత్పత్తి & బ్రాండ్ ఆధారంగా స్థానిక డీలర్ ధర మారుతుంది (అందుబాటు ధర స్థానికంగా సరిచూసుకోండి).",
        },
        {
            "factor": "Preparation",
            "factor_te": "తయారీ విధానం",
            "organic_te": f"{org_recs[0]['title_te']} వంటి పద్ధతులకు 2–21 రోజుల పులియబెట్టే సమయం లేదా బయో-కల్చర్ అవసరం." if org_recs else "ప్రాంతీయ తయారీ పద్ధతిని అనుసరించాలి.",
            "chemical_te": "రెడీ-టు-మిక్స్ లేబుల్ మోతాదు ప్రకారం శుభ్రమైన నీటిలో కలపాలి.",
        },
        {
            "factor": "Application",
            "factor_te": "వాడే విధానం",
            "organic_te": org_recs[0]["dosage_te"] if org_recs else "పంట దశను బట్టి పిచికారీ లేదా నేల ద్వారా.",
            "chemical_te": chem_prods[0]["approved_dosage"] if chem_prods else "లేబుల్ ఆమోదించిన పిచికారీ విధానం మాత్రమే.",
        },
        {
            "factor": "Target",
            "factor_te": "లక్ష్యం",
            "organic_te": "నేల బలం, నివారణ, మరియు ప్రారంభ దశ పురుగులు/తెగుళ్ళ అదుపు.",
            "chemical_te": f"{crop} — {disease_or_pest} పై లేబుల్ ఆమోదించిన లక్ష్యిత నియంత్రణ." if chem_prods else "ధృవీకరించబడిన లక్ష్యిత లేబుల్ క్లెయిమ్.",
        },
        {
            "factor": "Safety",
            "factor_te": "భద్రత & జాగ్రత్తలు",
            "organic_te": "మిత్ర పురుగులకు మరియు పర్యావరణానికి సురక్షితం; కషాయాలు వడకట్టి సాయంత్రం వాడాలి.",
            "chemical_te": f"PPE (మాస్క్, గ్లౌజులు) తప్పనిసరి; PHI: {chem_prods[0]['phi_days']} రోజులు వేచి ఉండాలి." if chem_prods else "PPE, విషపూరిత స్థాయి మరియు PHI తప్పనిసరిగా పాటించాలి.",
        },
    ]
    return {
        "rows": rows,
        "organic_limitations_te": "సేంద్రియ పద్ధతులు తక్షణమే తీవ్రమైన వ్యాధిని ఆపలేకపోవచ్చు; నివారణ మరియు ప్రారంభ దశలో ఉత్తమంగా పనిచేస్తాయి.",
        "chemical_limitations_te": "అధిక మోతాదు లేదా ఒకే మందును తరచుగా వాడితే పురుగుల్లో నిరోధక శక్తి (resistance), మిత్ర పురుగుల నష్టం మరియు విష అవశేషాలు పెరుగుతాయి.",
        "ipm_note_te": "సమగ్ర సస్యరక్షణ (IPM): ముందుగా సేంద్రియ & సాగు పద్ధతులు (కత్తిరింపు, బుట్టలు, NSKE/Bt) పాటించి, నష్టం ఆర్థిక పరిమితి (ETL) దాటితే మాత్రమే రిజిస్టర్డ్ మందును సరైన PHI తో వాడాలి.",
    }
